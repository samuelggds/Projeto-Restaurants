import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism, totalmem } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import authTokenService from '../../modules/auth/services/AuthTokenService.js';
import {
  apiRequest, prisma, resetTenantE2EDatabase, seedTenantE2EFixture, connectTenantSocket,
} from '../multiTenant/tenantE2EHarness.js';
import { startRuntimeTestProcess } from './runtimeTestProcess.js';
import { assessStage, PERFORMANCE_LIMITS, percentileMs, ratePerSecond, retainedHeapAssessment } from './runtimePerformanceMetrics.js';

type Replica = Awaited<ReturnType<typeof startRuntimeTestProcess>>;
type Socket = Awaited<ReturnType<typeof connectTenantSocket>>;
type Sample = {
  pid: number;
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number; arrayBuffers: number };
  cpu: { user: number; system: number };
  eventLoop: { samples: number; p95Ms: number; p99Ms: number; maxMs: number; utilization: number };
  gc: boolean;
};
const INITIAL_STOCK = 1000;
const TENANTS = 120;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

async function snapshot(replica: Replica, gc = false): Promise<Sample> {
  const response = await fetch(replica.baseUrl + '/__runtime/performance' + (gc ? '?gc=1' : ''), {
    method: 'POST', signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, 'fixture telemetry must be available');
  const value = await response.json() as Sample;
  assert.equal(value.pid, replica.pid);
  assert.equal(value.gc, gc);
  assert.ok(value.memory.heapUsed > 0 && value.memory.rss > 0);
  assert.ok(Number.isFinite(value.eventLoop.p99Ms));
  return value;
}

async function seedPerformanceTenants() {
  const fixture = await seedTenantE2EFixture();
  const tenants: Array<{ id: number; productId: number; token: string }> = [];
  for (let i = 0; i < TENANTS; i++) {
    const restaurant = await prisma.restaurant.create({ data: {
      name: 'Performance ' + i, slug: 'performance-' + i,
      email: 'performance-' + i + '@tenant-e2e.test', active: true,
    } });
    await prisma.subscription.create({ data: {
      restaurantId: restaurant.id, plan: 'PREMIUM', status: 'ATIVA',
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    } });
    await prisma.restaurantSettings.create({ data: { restaurantId: restaurant.id, soundNotifications: false } });
    const user = await prisma.user.create({ data: {
      restaurantId: restaurant.id, name: 'Performance admin ' + i,
      email: 'performance-admin-' + i + '@tenant-e2e.test', password: fixture.users.adminA.password,
      role: 'ADMIN', active: true,
    } });
    const category = await prisma.category.create({ data: { name: 'Performance', restaurantId: restaurant.id } });
    const product = await prisma.product.create({ data: {
      name: 'Synthetic product', price: 25, stock: INITIAL_STOCK, active: true,
      saleMode: 'COMPLETE', restaurantId: restaurant.id, categoryId: category.id,
    } });
    tenants.push({ id: restaurant.id, productId: product.id, token: authTokenService.createAccessToken(user) });
  }
  return tenants;
}

export async function runRuntimePerformanceScenario(extended: boolean) {
  await resetTenantE2EDatabase();
  const tenants = await seedPerformanceTenants();
  const replicas: Replica[] = [];
  const sockets: Socket[] = [];
  const attempts = new Map<string, number>();
  const confirmed = new Map<number, number>();
  const events = new Map<number, number>();
  let integrityErrors = 0;
  let duplicateEvents = 0;
  let disconnects = 0;
  let sequence = 0;
  const heapCheckpoints: Sample[][] = [];
  const stages: Array<Awaited<ReturnType<typeof runStage>>> = [];
  const reportPath = '../artifacts/runtime-performance.json';
  let completed = false;
  let integrity: Record<string, number> | null = null;
  let memory: Array<ReturnType<typeof retainedHeapAssessment> & { pid: number }> = [];
  let stressOutcome = 'not-run';
  let failure: string | null = null;

  async function collect(gc = false) {
    return Promise.all(replicas.map(replica => snapshot(replica, gc)));
  }

  async function runStage(name: string, ordersPerSecond: number, seconds: number) {
    await collect(); // reset per-replica histogram immediately before load
    const create: number[] = [], read: number[] = [], dispatch: number[] = [];
    const pending = new Set<Promise<void>>();
    const statuses: Record<string, number> = {};
    let submitted = 0, succeeded = 0, failed = 0, rateLimited = 0, maxPending = 0;
    let generatorLimited = false;
    const groups = ordersPerSecond * seconds;
    const started = performance.now();

    async function request(index: number, write: boolean) {
      const tenant = tenants[index % tenants.length];
      const replica = replicas[(index + Math.floor(index / TENANTS)) % replicas.length];
      const begin = performance.now();
      const key = write ? randomUUID() : undefined;
      if (key) attempts.set(hash(key), tenant.id);
      submitted++;
      try {
        const result = await apiRequest(replica.baseUrl, write ? '/orders' : '/orders?queue=ACTIVE&limit=25', tenant.token,
          write ? {
            method: 'POST', headers: { 'Idempotency-Key': key! }, signal: AbortSignal.timeout(15_000),
            json: { restaurantId: tenant.id, type: 'RETIRADA', paymentMethod: 'DINHEIRO',
              items: [{ productId: tenant.productId, quantity: 1 }] },
          } : { signal: AbortSignal.timeout(15_000) });
        const status = result.response.status;
        statuses[String(status)] = (statuses[String(status)] || 0) + 1;
        if (status !== (write ? 201 : 200)) {
          if (status === 429) rateLimited++;
          failed++;
          return;
        }
        succeeded++;
        if (write) {
          const order = result.data;
          if (!Number.isSafeInteger(order?.id) || order.restaurantId !== tenant.id || confirmed.has(order.id))
            integrityErrors++;
          else confirmed.set(order.id, tenant.id);
        } else if (!Array.isArray(result.data?.orders) || result.data.orders.length > 25 ||
            result.data.orders.some((order: {restaurantId: number}) => order.restaurantId !== tenant.id)) integrityErrors++;
      } catch {
        statuses.transport = (statuses.transport || 0) + 1;
        failed++;
      } finally {
        (write ? create : read).push(performance.now() - begin);
      }
    }

    const submit = (job: Promise<void>) => {
      pending.add(job);
      maxPending = Math.max(maxPending, pending.size);
      void job.then(() => pending.delete(job));
    };
    for (let i = 0; i < groups; i++) {
      const target = started + i * 1000 / ordersPerSecond;
      await pause(Math.max(0, target - performance.now()));
      dispatch.push(Math.max(0, performance.now() - target));
      if (pending.size + 3 > PERFORMANCE_LIMITS.maxPending) {
        generatorLimited = true;
        break;
      }
      const index = sequence++;
      submit(request(index, true));
      submit(request(index * 2, false));
      submit(request(index * 2 + 1, false));
    }
    await Promise.all([...pending]);
    const durationMs = Math.round(performance.now() - started);
    const samples = await collect();
    assert.ok(samples.every(sample => sample.eventLoop.samples > 0), 'each API must contribute event loop observations');
    const metrics = {
      scheduled: groups * 3, submitted, succeeded, failed, rateLimited, generatorLimited,
      createP95Ms: percentileMs(create, 0.95), createP99Ms: percentileMs(create, 0.99),
      readP95Ms: percentileMs(read, 0.95), readP99Ms: percentileMs(read, 0.99),
      generatorP95Ms: percentileMs(dispatch, 0.95),
      loopP99Ms: Math.max(...samples.map(sample => sample.eventLoop.p99Ms)),
    };
    return { name, seconds, offeredRps: ordersPerSecond * 3, durationMs,
      submittedRps: ratePerSecond(submitted, durationMs),
      successfulRps: ratePerSecond(succeeded, durationMs),
      maxPending, statuses, ...metrics, samples, assessment: assessStage(metrics) };
  }

  async function stage(name: string, ordersPerSecond: number, seconds: number, required: boolean) {
    const result = await runStage(name, ordersPerSecond, seconds);
    stages.push(result);
    console.log('PERFORMANCE_STAGE', JSON.stringify({ name, offeredRps: result.offeredRps,
      successfulRps: result.successfulRps, failed: result.failed, assessment: result.assessment }));
    if (required) assert.ok(result.assessment.passed, name + ': ' + result.assessment.reasons.join(', '));
    return result;
  }

  async function verifyIntegrity() {
    // Match durable writes to submitted idempotency keys even when the HTTP result was uncertain.
    const ids = tenants.map(tenant => tenant.id);
    const rows = await prisma.order.findMany({ where: { restaurantId: { in: ids } },
      select: { id: true, restaurantId: true, creationRequestKey: true } });
    const deadline = Date.now() + 30_000;
    while (rows.some(row => !events.has(row.id)) && Date.now() < deadline) await pause(100);
    const seenKeys = new Set<string>();
    const counts = new Map<number, number>();
    const persisted = new Map(rows.map(row => [row.id, row.restaurantId]));
    let invalidOrders = 0;
    for (const row of rows) {
      if (!row.creationRequestKey || attempts.get(row.creationRequestKey) !== row.restaurantId ||
          seenKeys.has(row.creationRequestKey)) invalidOrders++;
      else seenKeys.add(row.creationRequestKey);
      counts.set(row.restaurantId, (counts.get(row.restaurantId) || 0) + 1);
    }
    const missingConfirmed = [...confirmed].filter(([id, tenant]) => persisted.get(id) !== tenant).length;
    const missingEvents = rows.filter(row => events.get(row.id) !== row.restaurantId).length;
    const unexpectedEvents = [...events].filter(([id, tenant]) => persisted.get(id) !== tenant).length;
    const products = await prisma.product.findMany({ where: { restaurantId: { in: ids } },
      select: { restaurantId: true, stock: true } });
    const invalidStock = products.filter(product =>
      product.stock !== INITIAL_STOCK - (counts.get(product.restaurantId) || 0)).length;
    integrity = { attemptedOrders: attempts.size, confirmedOrders: confirmed.size, committedOrders: rows.length,
      ambiguousCommittedOrders: rows.length - confirmed.size, invalidOrders, missingConfirmed, missingEvents,
      unexpectedEvents, invalidStock, duplicateEvents, disconnects, integrityErrors };
    assert.equal(products.length, TENANTS);
    assert.equal(invalidOrders + missingConfirmed + missingEvents + unexpectedEvents + invalidStock + integrityErrors, 0,
      'isolation, unique writes, stock and realtime delivery must survive all load phases');
    assert.equal(disconnects, 0, 'all subscribed sockets must remain connected');
  }

  try {
    for (let i = 0; i < 2; i++) replicas.push(await startRuntimeTestProcess({ performanceMetrics: true }));
    for (let i = 0; i < tenants.length; i++) {
      const tenant = tenants[i];
      const socket = await connectTenantSocket(replicas[(i + 1) % replicas.length].baseUrl, tenant.token);
      sockets.push(socket);
      socket.on('disconnect', () => { disconnects++; });
      socket.on('new-order', (order: { id: number; restaurantId: number }) => {
        if (order.restaurantId !== tenant.id || !Number.isSafeInteger(order.id)) integrityErrors++;
        if (events.has(order.id)) duplicateEvents++;
        else events.set(order.id, tenant.id);
      });
    }
    await stage('warmup', 10, 10, true);
    await pause(2000);
    heapCheckpoints.push(await collect(true));
    // Keep the same processes, sockets, pool and database for all soak windows.
    // Long runs last 30 minutes; the PR profile is only a one-minute smoke.
    for (let i = 0; i < (extended ? 6 : 3); i++) {
      await stage('soak-' + (i + 1), 10, extended ? 300 : 20, true);
      await pause(2000);
      heapCheckpoints.push(await collect(true));
    }
    memory = replicas.map((replica, index) => ({
      pid: replica.pid,
      ...retainedHeapAssessment(heapCheckpoints.map(samples => samples[index].memory.heapUsed)),
    }));
    assert.ok(memory.every(result => !result.exceeded), 'sustained large retained-heap growth detected');
    stressOutcome = 'configured-ceiling-reached-without-breach';
    for (const ordersPerSecond of [10, 20, 40, 80]) {
      const result = await stage('stress-' + ordersPerSecond * 3 + 'rps', ordersPerSecond, extended ? 30 : 12, false);
      if (!result.assessment.passed) {
        stressOutcome = result.assessment.reasons.includes('generator-limit') ? 'generator-limited' :
          result.assessment.reasons.includes('http-rate-limit') ? 'rate-limited' : 'service-target-breach';
        break;
      }
    }
    await pause(5000);
    await stage('recovery', 10, 15, true);
    await verifyIntegrity();
    completed = true;
  } catch (error) {
    // Report only fixed diagnostic categories; no request bodies, tokens or raw provider errors.
    failure = error instanceof assert.AssertionError ? 'assertion-failed' : 'runtime-failed';
    throw error;
  } finally {
    await mkdir('../artifacts', { recursive: true });
    await writeFile(reportPath, JSON.stringify({
      timestamp: new Date().toISOString(), completed, failure,
      profile: extended ? 'extended' : 'smoke', restaurants: TENANTS, apiProcesses: replicas.length,
      sockets: sockets.length, cpuParallelism: availableParallelism(), memoryGb: Math.round(totalmem() / 1024 ** 3),
      limits: PERFORMANCE_LIMITS, stages, heapCheckpoints, memory, stressOutcome, integrity,
      limitations: 'Synthetic loopback with cash orders, fixture-only raised HTTP rate ceiling, two API processes. Retained heap is a bounded regression heuristic, not proof of absence of leaks. Stress stops at first SLO breach, generator/rate limit or configured ceiling; no production capacity claim.',
    }, null, 2) + '\n');
    sockets.forEach(socket => socket.disconnect());
    await Promise.all(replicas.map(replica => replica.close()));
  }
}
