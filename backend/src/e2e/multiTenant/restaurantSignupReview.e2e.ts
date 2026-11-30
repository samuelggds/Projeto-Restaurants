import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import bcrypt from 'bcrypt';
import sharp from 'sharp';
import type { RestaurantSignupStatus } from '@prisma/client';
import authTokenService from '../../modules/auth/services/AuthTokenService.js';
import { initialStorefronts } from '../../modules/restaurants/services/initialStorefronts.js';
import { signupGateway } from '../../modules/restaurants/services/signupPaymentService.js';
import { menuOwnerKey, portalKeyFor } from '../../modules/restaurants/services/trialSignupCredentials.js';
import { apiRequest, prisma, resetTenantE2EDatabase, seedTenantE2EFixture, startTenantTestApplication } from './tenantE2EHarness.js';

test('abertura paga pelo super admin, edição da vitrine e estorno de pedidos recusados', async (t) => {
  await resetTenantE2EDatabase();
  const fixture = await seedTenantE2EFixture();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const hash = await bcrypt.hash('RestaurantePago!2026', 4);
  const superAdmin = await prisma.user.create({ data: {
    name: 'Operadora', email: 'operadora@tenant-e2e.test', role: 'SUPER_ADMIN', password: hash,
  } });
  const admin = authTokenService.createAccessToken(superAdmin);
  const queue = '/super-admin/signup-requests';
  const paidAt = new Date('2026-11-03T15:00:00.000Z');
  async function application(number: number, status: RestaurantSignupStatus = 'PENDING') {
    const paid = status !== 'AWAITING_PAYMENT';
    return prisma.restaurantSignupRequest.create({ data: {
      id: randomUUID(), status, email: `signup-${number}@tenant-e2e.test`, ownerName: 'Dona da pizzaria',
      restaurantName: 'Pizzaria da Vila', whatsapp: '11999110000', category: 'PIZZARIA', plan: 'PREMIUM',
      monthlyFee: 86.75, paidAt: paid ? paidAt : null, paymentReference: paid ? String(number) : null, passwordHash: hash,
    } });
  }
  const pending = await application(7001);
  const denied = await application(7002);
  const unpaid = await application(7003, 'AWAITING_PAYMENT');
  const unsubmitted = await application(7004, 'PAID');
  const mismatch = await application(7005);
  const payments = [pending, denied, unsubmitted, mismatch];
  const provider = t.mock.method(signupGateway, 'get', async (reference: string) => {
    const row = payments.find(item => item.paymentReference === reference)!;
    return { id: Number(reference), external_reference: 'restaurant-signup:' + row.id, metadata: { signup_request_id: row.id },
      live_mode: true, currency_id: 'BRL', status: 'approved', transaction_amount: row === mismatch ? 10 : 86.75 };
  });
  const decide = (id: string, token: string | undefined, decision: 'APPROVED' | 'REJECTED', reason?: string) =>
    apiRequest(app.baseUrl, queue + '/' + id, token, { method: 'PATCH', json: { decision, reason } });

  await t.test('lista somente pedidos enviados e exige SUPER_ADMIN para cada operação', async () => {
    assert.equal((await apiRequest(app.baseUrl, queue)).response.status, 401);
    for (const url of [queue, queue + '?status=APPROVED', queue + '?status=REJECTED']) {
      assert.equal((await apiRequest(app.baseUrl, url, fixture.tokens.adminA)).response.status, 403);
    }
    assert.equal((await decide(pending.id, fixture.tokens.adminA, 'APPROVED')).response.status, 403);
    assert.equal((await decide(denied.id, fixture.tokens.adminA, 'REJECTED', 'Revisar cadastro')).response.status, 403);
    assert.equal((await apiRequest(app.baseUrl, queue + '/' + denied.id + '/refund-retry', fixture.tokens.adminA, { method: 'POST' })).response.status, 403);
    assert.equal(provider.mock.callCount(), 0);
    const list = await apiRequest(app.baseUrl, queue, admin);
    assert.equal(list.response.status, 200, JSON.stringify(list.data));
    assert.deepEqual(new Set(list.data.requests.map((row: {id: string}) => row.id)), new Set([pending.id, denied.id, mismatch.id]));
    assert.doesNotMatch(JSON.stringify(list.data), /passwordHash|paymentReference|menuItems|checkoutUrl/u);
    for (const row of [unpaid, unsubmitted, mismatch]) {
      assert.equal((await decide(row.id, admin, 'APPROVED')).response.status, 409);
      assert.equal(await prisma.restaurant.count({ where: { email: row.email } }), 0);
    }
  });

  await t.test('aprovações simultâneas abrem uma única loja, com o cardápio revisado e a primeira fatura já paga', async () => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8mQAAAAASUVORK5CYII=';
    const asset = await prisma.trialSignupMenuAsset.create({ data: {
      id: randomUUID(), ownerKey: menuOwnerKey(pending.email), requestId: pending.id, image, expiresAt: new Date(0),
    } });
    await prisma.restaurantSignupRequest.update({ where: { id: pending.id }, data: { menuItems: [
      { name: 'Pizza da Vila', description: 'Massa da casa', price: 44.90, category: 'Pizzas', imageId: asset.id },
    ] } });
    const approvals = await Promise.all([decide(pending.id, admin, 'APPROVED'), decide(pending.id, admin, 'APPROVED')]);
    for (const result of approvals) assert.equal(result.response.status, 200, JSON.stringify(result.data));
    const row = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: pending.id } });
    assert.equal(row.status, 'APPROVED'); assert.equal(row.decidedById, superAdmin.id);
    assert.equal(row.passwordHash, null); assert.equal(row.menuItems, null);
    assert.equal(await prisma.trialSignupMenuAsset.count({ where: { requestId: row.id } }), 0);
    const store = await prisma.restaurant.findUniqueOrThrow({ where: { id: row.restaurantId! } });
    const restaurantId = store.id;
    assert.equal(await prisma.restaurant.count({ where: { email: pending.email } }), 1);
    assert.equal(await prisma.user.count({ where: { restaurantId } }), 1);
    const owner = await prisma.user.findFirstOrThrow({ where: { restaurantId, role: 'ADMIN' } });
    assert.equal(owner.password, hash); assert.ok(owner.emailVerifiedAt);
    const subscriptions = await prisma.subscription.findMany({ where: { restaurantId } });
    assert.equal(subscriptions.length, 1); const [subscription] = subscriptions;
    assert.equal(subscription.status, 'ATIVA'); assert.equal(subscription.plan, 'PREMIUM'); assert.equal(subscription.trialEndsAt, null);
    assert.ok(subscription.currentPeriodStart && subscription.currentPeriodEnd && subscription.currentPeriodEnd > subscription.currentPeriodStart);
    const invoices = await prisma.invoice.findMany({ where: { restaurantId } });
    assert.equal(invoices.length, 1); assert.equal(invoices[0].status, 'PAGO'); assert.equal(invoices[0].total.toString(), '86.75');
    assert.deepEqual(invoices[0].paidAt, paidAt); assert.equal(invoices[0].paymentExternalId, pending.paymentReference);
    const products = await prisma.product.findMany({ where: { restaurantId } });
    assert.deepEqual(products.map(item => [item.name, item.image]), [['Pizza da Vila', image]]);
    const opened = await apiRequest(app.baseUrl, '/admin-portal/' + store.slug + '/exchange', undefined, { method: 'POST', json: { key: portalKeyFor(row.id) } });
    assert.equal(opened.response.status, 200, JSON.stringify(opened.data));
    assert.equal((await decide(pending.id, admin, 'REJECTED', 'Não permitido')).response.status, 409);
    const token = authTokenService.createAccessToken(owner);
    const settings = await apiRequest(app.baseUrl, '/settings', token);
    assert.equal(settings.response.status, 200, JSON.stringify(settings.data));
    const path = '/settings/' + settings.data.id;
    const storefront = '/settings/public/slug/' + store.slug;
    const initial = (await apiRequest(app.baseUrl, storefront)).data.restaurant;
    assert.equal(initial.logo, initialStorefronts.PIZZARIA.logo); assert.equal(initial.coverImage, initialStorefronts.PIZZARIA.coverImage);
    assert.deepEqual(initial.banners.map((banner: { image: string }) => banner.image), initialStorefronts.PIZZARIA.banners.map(banner => banner.image));
    const png = await sharp(randomBytes(380 * 380 * 3), { raw: { width: 380, height: 380, channels: 3 } }).png().toBuffer();
    const uploaded = 'data:image/png;base64,' + png.toString('base64');
    const images = { restaurantLogo: uploaded, restaurantCoverImage: uploaded };
    assert.ok(JSON.stringify(images).length > 1024 * 1024);
    assert.equal((await apiRequest(app.baseUrl, path, undefined, { method: 'PUT', json: images })).response.status, 401);
    const changed = await apiRequest(app.baseUrl, path, token, { method: 'PUT', json: images });
    assert.equal(changed.response.status, 200, JSON.stringify(changed.data).slice(0, 350));
    const changeBanner = await apiRequest(app.baseUrl, '/banners/' + initial.banners[0].id, token, { method: 'PUT', json: { image: '/demo/dessert.webp' } });
    assert.equal(changeBanner.response.status, 200, JSON.stringify(changeBanner.data));
    const removeBanner = await apiRequest(app.baseUrl, '/banners/' + initial.banners[1].id, token, { method: 'DELETE' });
    assert.ok(removeBanner.response.ok, JSON.stringify(removeBanner.data));
    assert.equal((await decide(pending.id, admin, 'APPROVED')).response.status, 200);
    const edited = (await apiRequest(app.baseUrl, storefront)).data.restaurant;
    for (const url of [edited.logo, edited.coverImage]) {
      assert.match(url, /^\/public-media\//u);
      const response = await fetch(app.baseUrl + url);
      assert.equal(response.status, 200); assert.ok(Buffer.from(await response.arrayBuffer()).equals(png));
    }
    assert.deepEqual(edited.banners.map((banner: { image: string }) => banner.image), ['/demo/dessert.webp']);
    assert.equal(await prisma.auditLog.count({ where: { restaurantId, action: 'RESTAURANT_SIGNUP_APPROVED' } }), 1);
  });

  await t.test('recusa confirma estorno na fila, sem criar loja; repetição preserva decisão e estorno final', async () => {
    const reject = (reason: string) => decide(denied.id, admin, 'REJECTED', reason);
    assert.equal((await reject('')).response.status, 400);
    const count = await prisma.invoice.count();
    for (const result of await Promise.all([reject('Dados insuficientes'), reject('Dados insuficientes')])) {
      assert.equal(result.response.status, 200, JSON.stringify(result.data));
    }
    assert.equal((await decide(denied.id, admin, 'APPROVED')).response.status, 409);
    const rejected = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: denied.id } });
    assert.equal(rejected.rejectionReason, 'Dados insuficientes'); assert.equal(rejected.refundStatus, 'PENDING'); assert.ok(rejected.refundNextAttemptAt);
    assert.equal(rejected.passwordHash, null); assert.equal(rejected.restaurantId, null); assert.equal(await prisma.invoice.count(), count);
    assert.equal(await prisma.restaurant.count({ where: { email: denied.email } }), 0);
    assert.equal(await prisma.user.count({ where: { email: denied.email } }), 0);
    const retry = () => apiRequest(app.baseUrl, queue + '/' + denied.id + '/refund-retry', admin, { method: 'POST' });
    await prisma.restaurantSignupRequest.update({ where: { id: denied.id }, data: { refundStatus: 'FAILED' } });
    assert.equal((await retry()).data.refundStatus, 'PENDING');
    await prisma.restaurantSignupRequest.update({ where: { id: denied.id }, data: { refundStatus: 'REFUNDED' } });
    assert.equal((await retry()).data.refundStatus, 'REFUNDED');
    assert.equal((await reject('Outro motivo')).response.status, 200);
    const list = await apiRequest(app.baseUrl, queue + '?status=REJECTED', admin);
    assert.equal(list.data.requests[0].refundStatus, 'REFUNDED'); assert.equal(list.data.requests[0].rejectionReason, 'Dados insuficientes');
  });
});
