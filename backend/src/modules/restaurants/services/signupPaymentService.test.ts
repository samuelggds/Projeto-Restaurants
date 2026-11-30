import assert from 'node:assert/strict';
import test from 'node:test';
import { PaymentRefund, Preference } from 'mercadopago';
import { matchesSignupPayment, signupGateway } from './signupPaymentService.js';

const quote = {
  id: '970bef6b-0316-4261-af69-864a0357d093',
  monthlyFee: 149.9,
  email: 'dona@example.test',
  plan: 'PREMIUM',
};
const payment = {
  api_response: {
    status: 200,
    headers: ['content-type', ['application/json']] as [string, string[]],
  },
  id: 67412,
  transaction_amount: 149.9,
  currency_id: 'BRL',
  live_mode: true,
  external_reference: 'restaurant-signup:' + quote.id,
  metadata: { signup_request_id: quote.id },
};

test('somente o pagamento em produção com o valor, moeda e referências correspondentes comprova a primeira mensalidade', (t) => {
  const originalMode = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => {
    if (originalMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalMode;
  });
  assert.equal(matchesSignupPayment(payment, '67412', quote), true);
  for (const invalid of [
    { id: 67413 },
    { external_reference: 'pedido:123' },
    { metadata: {} },
    { currency_id: 'USD' },
    { transaction_amount: 149.89 },
    { live_mode: false },
  ])
    assert.equal(matchesSignupPayment({ ...payment, ...invalid }, '67412', quote), false);
});

test('checkout da plataforma e devoluções usam a transação original e as chaves corretas nas chamadas ao SDK', async (t) => {
  const config = {
    FRONTEND_URL: 'https://loja.example.test',
    BACKEND_URL: 'https://api.example.test',
    PLATFORM_MP_ACCESS_TOKEN: 'token-local-do-teste',
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const url = 'https://www.mercadopago.com.br/checkout/test';
  const checkout = t.mock.method(Preference.prototype, 'create', async () => ({ init_point: url }));
  const full = t.mock.method(PaymentRefund.prototype, 'total', async () => ({}));
  const partial = t.mock.method(PaymentRefund.prototype, 'create', async () => ({}));
  assert.equal(await signupGateway.createCheckout(quote), url);
  const [{ body, requestOptions }] = checkout.mock.calls[0].arguments;
  assert.equal(body?.items[0].unit_price, quote.monthlyFee);
  assert.equal(body?.items[0].currency_id, 'BRL');
  assert.equal(body?.metadata?.signup_request_id, quote.id);
  assert.equal(
    body?.notification_url,
    'https://api.example.test/restaurant-trials/payment-webhook?source_news=webhooks',
  );
  assert.equal(requestOptions?.idempotencyKey, quote.id);
  await signupGateway.refund('67412');
  await signupGateway.refund('67412');
  await signupGateway.refund('67413');
  assert.deepEqual(full.mock.calls[0].arguments, full.mock.calls[1].arguments);
  assert.equal(full.mock.calls[0].arguments[0].payment_id, '67412');
  assert.notEqual(
    full.mock.calls[0].arguments[0].requestOptions?.idempotencyKey,
    full.mock.calls[2].arguments[0].requestOptions?.idempotencyKey,
  );
  await signupGateway.refund('67412', 4990);
  assert.deepEqual(partial.mock.calls[0].arguments[0].body, { amount: 49.9 });
  assert.equal(partial.mock.calls[0].arguments[0].payment_id, '67412');
});
