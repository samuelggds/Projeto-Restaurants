import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import {
  apiRequest,
  prisma,
  resetTenantE2EDatabase,
  runtimePrisma,
  seedTenantE2EFixture,
  startTenantTestApplication,
} from './tenantE2EHarness.js';
import {
  drainSignupRefunds,
  reconcileSignupPayment,
  signupGateway,
} from '../../modules/restaurants/services/signupPaymentService.js';
import { issueMenuSession } from '../../modules/restaurants/services/trialSignupCredentials.js';

after(async () => {
  await prisma.$disconnect();
  await runtimePrisma.$disconnect();
});

test('notificação assinada e consulta ao provedor confirmam pagamento e devolução integral ao pagador original', async (t) => {
  await resetTenantE2EDatabase();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const id = randomUUID(),
    email = 'financeiro@example.test',
    paymentId = '90401';
  const secret = 'signed-notification-only-for-this-test';
  const previous = process.env.MP_WEBHOOK_SECRET;
  process.env.MP_WEBHOOK_SECRET = secret;
  t.after(() => {
    if (previous) process.env.MP_WEBHOOK_SECRET = previous;
    else delete process.env.MP_WEBHOOK_SECRET;
  });
  const proof = { email, menuToken: issueMenuSession(email, id).menuToken };
  const row = () => prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id } });
  await prisma.restaurantSignupRequest.create({
    data: {
      id,
      email,
      ownerName: 'Dona Ana',
      restaurantName: 'Padaria Ana',
      category: 'PADARIA',
      plan: 'BASICO',
      whatsapp: '85999990000',
      monthlyFee: 79.9,
      status: 'AWAITING_PAYMENT',
    },
  });
  const post = (path: string, json: Record<string, unknown>) =>
    apiRequest(app.baseUrl, '/restaurant-trials/' + path, undefined, { method: 'POST', json });
  let amount = 78,
    returned = 0,
    status = 'approved';
  let refundProcessing = false;
  let refundUnavailable = true;
  const retryNow = () =>
    prisma.restaurantSignupRequest.update({
      where: { id },
      data: { refundNextAttemptAt: new Date() },
    });
  t.mock.method(signupGateway, 'get', async (resourceId: string) => ({
    id: Number(resourceId),
    status,
    transaction_amount: amount,
    transaction_amount_refunded: returned,
    refunds: refundProcessing ? [{ status: 'in_process' }] : [],
    currency_id: 'BRL',
    external_reference: 'restaurant-signup:' + id,
    metadata: { signup_request_id: id },
    live_mode: true,
  }));
  const refund = t.mock.method(
    signupGateway,
    'refund',
    async (resourceId: string, remainingCents?: number) => {
      assert.equal(resourceId, paymentId);
      if (refundUnavailable) throw new Error('Falha temporária no provedor simulado.');
      assert.equal(remainingCents, returned ? 6990 : undefined);
      return { status: 'in_process' };
    },
  );
  const notify = (valid = true) => {
    const ts = String(Math.floor(Date.now() / 1000)),
      event = 'event-signup';
    const hash = createHmac('sha256', valid ? secret : 'unrelated')
      .update('id:' + paymentId + ';request-id:' + event + ';ts:' + ts + ';')
      .digest('hex');
    return fetch(
      app.baseUrl + '/restaurant-trials/payment-webhook?type=payment&data.id=' + paymentId,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-signature': 'ts=' + ts + ',v1=' + hash,
          'x-request-id': event,
        },
        body: JSON.stringify({ type: 'payment', data: { id: paymentId } }),
      },
    );
  };
  assert.equal((await post('checkout', proof)).response.status, 410);
  assert.equal((await notify(false)).status, 401);
  assert.equal((await notify()).status, 200);
  assert.equal((await row()).status, 'AWAITING_PAYMENT');
  amount = 79.9;
  assert.equal((await notify()).status, 200);
  assert.equal((await row()).status, 'PAID');
  assert.equal((await post('submit', proof)).data.status, 'PENDING');
  await drainSignupRefunds();
  assert.equal(refund.mock.callCount(), 0);
  await prisma.restaurantSignupRequest.update({
    where: { id },
    data: { status: 'REJECTED', refundStatus: 'PENDING', refundNextAttemptAt: new Date() },
  });
  await Promise.all([drainSignupRefunds(), drainSignupRefunds()]);
  assert.equal(refund.mock.callCount(), 1);
  assert.equal((await row()).refundStatus, 'FAILED');
  refundUnavailable = false;
  await retryNow();
  await drainSignupRefunds();
  assert.equal((await row()).refundStatus, 'PENDING');
  refundProcessing = true;
  await retryNow();
  await drainSignupRefunds();
  assert.equal(refund.mock.callCount(), 2);
  refundProcessing = false;
  returned = 10;
  assert.equal((await notify()).status, 200);
  assert.equal((await row()).refundedAt, null);
  await retryNow();
  await drainSignupRefunds();
  assert.equal(refund.mock.callCount(), 3);
  returned = 79.9;
  status = 'refunded';
  assert.equal((await notify()).status, 200);
  const result = (await post('status', proof)).data;
  assert.equal(result.status, 'REJECTED');
  assert.equal(result.refundStatus, 'REFUNDED');
  assert.ok(result.refundedAt);
  assert.equal((await notify()).status, 200);
  await drainSignupRefunds();
  assert.equal(refund.mock.callCount(), 3);
  assert.equal((await row()).refundedAt?.toISOString(), result.refundedAt);
  assert.equal(await prisma.restaurant.count(), 0);
});

test('dono pode converter o cadastro antigo em teste grátis e pagamento tardio volta para o pagador', async (t) => {
  await resetTenantE2EDatabase();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const id = randomUUID(),
    email = 'conversao@example.test';
  await prisma.restaurantSignupRequest.create({
    data: {
      id,
      email,
      ownerName: 'Cliente',
      restaurantName: 'Cantina',
      category: 'RESTAURANTE',
      plan: 'PREMIUM',
      whatsapp: '11999990000',
      monthlyFee: 149.9,
      status: 'AWAITING_PAYMENT',
      checkoutUrl: 'https://www.mercadopago.com.br/checkout/teste',
    },
  });
  const proof = { email, menuToken: issueMenuSession(email, id).menuToken };
  const post = (path: string) =>
    apiRequest(app.baseUrl, '/restaurant-trials/' + path, undefined, {
      method: 'POST',
      json: proof,
    });
  const decisions = await Promise.all([post('submit'), post('submit')]);
  for (const result of decisions)
    assert.deepEqual(result.data, { requestId: id, status: 'PENDING', trialDays: 15 });
  assert.equal((await post('checkout')).response.status, 410);
  const paymentId = '90409';
  t.mock.method(signupGateway, 'get', async () => ({
    id: Number(paymentId),
    status: 'approved',
    transaction_amount: 149.9,
    currency_id: 'BRL',
    external_reference: 'restaurant-signup:' + id,
    metadata: { signup_request_id: id },
    live_mode: true,
  }));
  const refund = t.mock.method(signupGateway, 'refund', async () => ({}));
  await reconcileSignupPayment(paymentId);
  assert.equal(refund.mock.calls[0].arguments[0], paymentId);
  const saved = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id } });
  assert.equal(saved.status, 'PENDING');
  assert.equal(saved.paidAt, null);
  assert.equal(saved.checkoutUrl, null);
});

test('apresentação é liberada uma vez por conta administrativa mesmo com acessos concorrentes', async (t) => {
  await resetTenantE2EDatabase();
  const { tokens } = await seedTenantE2EFixture();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const claim = (token: string) =>
    apiRequest(app.baseUrl, '/auth/admin-welcome/claim', token, { method: 'POST', json: {} });
  assert.deepEqual(
    (await Promise.all([claim(tokens.adminA), claim(tokens.adminA)]))
      .map((r) => r.data.showOnboarding)
      .sort(),
    [false, true],
  );
  assert.equal((await claim(tokens.adminB)).data.showOnboarding, true);
  assert.equal((await claim(tokens.customerA)).response.status, 403);
});
