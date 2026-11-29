import assert from 'node:assert/strict';
import http from 'node:http';
import { createInterface } from 'node:readline';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { Server } from 'socket.io';

// This executable is a loopback-only fixture, never a production entry point.
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DISTRIBUTED_STATE, 'postgres');
const url = new URL(process.env.DATABASE_URL!);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
assert.match(url.pathname, /(?:^|[_/-])(ci|e2e|test)(?:[_/-]|$)/i);
assert.equal(url.username, 'tenant_e2e_runtime');
assert.equal(process.env.DIRECT_URL, undefined);
assert.equal(process.env.TENANT_E2E_OWNER_DATABASE_URL, undefined);

const { default: app } = await import('../../app.js');
const { default: prisma } = await import('../../config/prisma.js');
const { assertSecureRuntimeDatabaseRole } = await import('../../database/tenantDbContext.js');
const { PostgresRateLimitStore } =
  await import('../../middlewares/security/PostgresRateLimitStore.js');
const { PostgresRealtimeTransport } = await import('../../realtime/postgresRealtimeTransport.js');
const { createSocketIoRealtimeTransport } =
  await import('../../realtime/socketIoRealtimeTransport.js');
const { registerRealtimeTransport } = await import('../../realtime/realtimePublisher.js');
const { registerRuntimeRealtimeProbe } = await import('../../runtime/runtimeReadiness.js');
const { socketAuth } = await import('../../socket/socketAuth.js');
const { socketHandler } = await import('../../socket/socketHandler.js');
await assertSecureRuntimeDatabaseRole();
const fixture = express();
fixture.get(
  '/__runtime/rate',
  rateLimit({
    store: new PostgresRateLimitStore('runtime-e2e-probe'),
    windowMs: 60_000,
    max: 3,
    standardHeaders: true,
    legacyHeaders: false,
  }),
  (_req, res) => res.json({ ok: true }),
);
// Only the isolated loopback E2E process exposes this diagnostic; production app is unchanged.
const measurePerformance = process.env.RUNTIME_TEST_PERFORMANCE === 'true';
const loopDelay = measurePerformance ? monitorEventLoopDelay({ resolution: 10 }) : null;
let previousUtilization = performance.eventLoopUtilization();
loopDelay?.enable();
if (loopDelay) {
  fixture.post('/__runtime/performance', (req, res) => {
    const collect = req.query.gc === '1';
    if (collect) {
      // Explicit GC only at quiescent checkpoints, never in the measured workload.
      if (typeof global.gc !== 'function') {
        res.status(503).json({ error: 'GC unavailable in performance fixture' });
        return;
      }
      global.gc();
      global.gc();
    }
    const utilization = performance.eventLoopUtilization(previousUtilization);
    previousUtilization = performance.eventLoopUtilization();
    const ms = (ns: number) => Math.round(ns / 1e6 * 100) / 100;
    const snapshot = {
      pid: process.pid,
      memory: process.memoryUsage(),
      cpu: process.cpuUsage(),
      eventLoop: {
        samples: loopDelay.count,
        p95Ms: ms(loopDelay.percentile(95)),
        p99Ms: ms(loopDelay.percentile(99)),
        maxMs: ms(loopDelay.max),
        utilization: utilization.utilization,
      },
      gc: collect,
    };
    loopDelay.reset();
    res.json(snapshot);
  });
}
fixture.use(app);
const server = http.createServer(fixture);
const io = new Server(server, { transports: ['websocket'], maxHttpBufferSize: 64 * 1024 });
io.use(socketAuth);
io.on('connection', socketHandler);
const relay = new PostgresRealtimeTransport(createSocketIoRealtimeTransport(io));
registerRealtimeTransport(relay);
registerRuntimeRealtimeProbe(() => relay.healthy());
await relay.start();
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address === 'object');
console.log(`RUNTIME_TEST_READY:http://127.0.0.1:${address.port}`);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  loopDelay?.disable();
  await relay.stop();
  io.disconnectSockets(true);
  await new Promise<void>((resolve) => io.close(() => resolve()));
  await prisma.$disconnect();
  process.exit(0);
}
const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
  const command = JSON.parse(line);
  if (command.action === 'close') void close();
  if (command.action === 'publish')
    void relay.to(command.room).emit(command.event, command.payload);
});
input.on('close', () => void close());
process.on('SIGTERM', () => void close());
