import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import bcrypt from 'bcrypt';
import sharp from 'sharp';
import type { RestaurantSignupStatus } from '@prisma/client';
import authTokenService from '../../modules/auth/services/AuthTokenService.js';
import adminPortal from '../../modules/adminPortal/services/AdminPortalAccessService.js';
import auditRetention from '../../modules/audit/jobs/AuditRetentionJob.js';
import { addBusinessDays } from '../../modules/billing/utils/dateUtils.js';
import { initialStorefronts } from '../../modules/restaurants/services/initialStorefronts.js';
import { currentOwnerWhatsappText, queueDueInvoiceWhatsapp } from '../../modules/restaurants/services/ownerWhatsappNotifications.js';
import { deliverPlatformWhatsappOutbox } from '../../modules/salesLeads/services/CommercialWhatsappService.js';
import { signupGateway } from '../../modules/restaurants/services/signupPaymentService.js';
import { menuOwnerKey, portalKeyFor } from '../../modules/restaurants/services/trialSignupCredentials.js';
import { apiRequest, prisma, resetTenantE2EDatabase, seedTenantE2EFixture, startTenantTestApplication } from './tenantE2EHarness.js';

test('teste gratuito aprovado pelo super admin, edição da vitrine e solicitações antigas já pagas', async (t) => {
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
  async function application(number: number, status: RestaurantSignupStatus = 'PENDING', trialDays: number | null = null) {
    const paid = trialDays === null && status !== 'AWAITING_PAYMENT';
    return prisma.restaurantSignupRequest.create({ data: {
      id: randomUUID(), status, email: `signup-${number}@tenant-e2e.test`, ownerName: 'Dona da pizzaria',
      restaurantName: 'Pizzaria da Vila', whatsapp: '11999110000', category: 'PIZZARIA', plan: 'PREMIUM',
      monthlyFee: 86.75, trialDays, paidAt: paid ? paidAt : null, paymentReference: paid ? String(number) : null, passwordHash: hash,
    } });
  }
  const pending = await application(7001, 'PENDING', 15);
  await prisma.restaurantSignupRequest.update({ where: { id: pending.id }, data: { whatsappConsentAt: new Date() } });
  const denied = await application(7002);
  const unpaid = await application(7003, 'AWAITING_PAYMENT');
  const unsubmitted = await application(7004, 'PAID');
  const mismatch = await application(7005);
  const prepaid = await application(7006);
  const freeDenied = await application(7007, 'PENDING', 15);
  const payments = [prepaid, denied, unsubmitted, mismatch];
  const provider = t.mock.method(signupGateway, 'get', async (reference: string) => {
    const row = payments.find(item => item.paymentReference === reference)!;
    return { id: Number(reference), external_reference: 'restaurant-signup:' + row.id, metadata: { signup_request_id: row.id },
      live_mode: true, currency_id: 'BRL', status: 'approved', transaction_amount: row === mismatch ? 10 : 86.75 };
  });
  const decide = (id: string, token: string | undefined, decision: 'APPROVED' | 'REJECTED', reason?: string) =>
    apiRequest(app.baseUrl, queue + '/' + id, token, { method: 'PATCH', json: { decision, reason } });

  await t.test('o mesmo link abre o login em clientes independentes mesmo após anos e respeita o restaurante e a revogação', async () => {
    const restaurant = await prisma.restaurant.create({ data: {
      name: 'Portal permanente', slug: 'portal-permanente', email: 'retencao@tenant-e2e.test',
    } });
    const context = { actorUserId: superAdmin.id, ipAddress: '192.0.2.41', requestId: 'teste-retencao' };
    const previous = await adminPortal.rotate(restaurant.id, context);
    const current = await adminPortal.rotate(restaurant.id, context);
    const other = fixture.restaurants.b;
    const otherLink = await adminPortal.rotate(other.id, context);
    const exchange = (slug: string, key: string) => apiRequest(app.baseUrl, `/admin-portal/${slug}/exchange`, undefined, {
      method: 'POST', credentials: 'omit', json: { key, grantVersion: 2 },
    });
    const verify = (slug: string, grant: string) => apiRequest(app.baseUrl, `/admin-portal/${slug}/verify`, undefined, {
      method: 'POST', credentials: 'omit', json: { grant },
    });
    const oldDate = new Date('2001-01-01T00:00:00Z');
    // Same timestamp for both rotations exercises the ID tie-breaker used in exchange.
    const ageEvents = () => prisma.auditLog.updateMany({ where: { restaurantId: restaurant.id }, data: { createdAt: oldDate } });
    await ageEvents();
    const first = await exchange(restaurant.slug, current.key);
    await auditRetention.execute();
    const retained = await prisma.auditLog.findMany({ where: {restaurantId: restaurant.id} });
    assert.deepEqual(retained.map(entry => entry.id), [current.rotationId]);
    assert.equal(retained[0].userId, null);
    assert.equal(retained[0].ipAddress, null);
    assert.equal(retained[0].requestId, null);
    assert.deepEqual(Object.keys(retained[0].metadata || {}), ['keyHash']);
    const second = await exchange(restaurant.slug, current.key);
    for (const client of [first, second]) {
      assert.equal(client.response.status, 200);
      assert.equal(client.data.expiresInSeconds, null);
      const checked = await verify(restaurant.slug, client.data.grant);
      assert.equal(checked.response.status, 200);
      assert.deepEqual(checked.data, { valid: true, restaurantId: restaurant.id, slug: restaurant.slug, expiresAt: null });
    }
    assert.equal((await apiRequest(app.baseUrl, '/settings', second.data.grant)).response.status, 401);
    assert.equal((await exchange(other.slug, current.key)).response.status, 404);
    assert.equal((await verify(other.slug, second.data.grant)).response.status, 404);
    const otherClient = await exchange(other.slug, otherLink.key);
    assert.equal(otherClient.response.status, 200);
    await assert.rejects(adminPortal.exchange(restaurant.slug, previous.key), {statusCode: 404});

    await adminPortal.revoke(restaurant.id, context);
    await ageEvents();
    await auditRetention.execute();
    const [revoked] = await prisma.auditLog.findMany({where: {restaurantId: restaurant.id}});
    assert.equal(revoked.action, 'ADMIN_PORTAL_KEY_REVOKED');
    assert.equal(revoked.metadata, null);
    assert.equal((await exchange(restaurant.slug, current.key)).response.status, 404);
    assert.equal((await verify(restaurant.slug, second.data.grant)).response.status, 404);
    assert.equal((await verify(other.slug, otherClient.data.grant)).response.status, 200);
  });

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
    assert.deepEqual(new Set(list.data.requests.map((row: {id: string}) => row.id)), new Set([pending.id, denied.id, mismatch.id, prepaid.id, freeDenied.id]));
    assert.doesNotMatch(JSON.stringify(list.data), /passwordHash|paymentReference|menuItems|checkoutUrl/u);
    for (const row of [unpaid, unsubmitted, mismatch]) {
      assert.equal((await decide(row.id, admin, 'APPROVED')).response.status, 409);
      assert.equal(await prisma.restaurant.count({ where: { email: row.email } }), 0);
    }
  });

  await t.test('aprovações simultâneas iniciam um único teste em dias úteis com o cardápio revisado, sem pagamento ou fatura', async () => {
    const gatewayReads = provider.mock.callCount();
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8mQAAAAASUVORK5CYII=';
    const asset = await prisma.trialSignupMenuAsset.create({ data: {
      id: randomUUID(), ownerKey: menuOwnerKey(pending.email), requestId: pending.id, image, expiresAt: new Date(0),
    } });
    await prisma.restaurantSignupRequest.update({ where: { id: pending.id }, data: { menuItems: [
      { name: 'Pizza da Vila', description: 'Massa da casa', price: 44.90, category: 'Pizzas', imageId: asset.id },
    ] } });
    await prisma.platformSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    const directory = '/super-admin/dashboard';
    assert.equal((await apiRequest(app.baseUrl, directory)).response.status, 401);
    assert.equal((await apiRequest(app.baseUrl, directory, fixture.tokens.adminA)).response.status, 403);
    const before = await apiRequest(app.baseUrl, directory, admin);
    assert.equal(before.response.status, 200, JSON.stringify(before.data).slice(0, 500));
    const approvals = await Promise.all([decide(pending.id, admin, 'APPROVED'), decide(pending.id, admin, 'APPROVED')]);
    for (const result of approvals) assert.equal(result.response.status, 200, JSON.stringify(result.data));
    const row = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: pending.id } });
    assert.equal(row.status, 'APPROVED'); assert.equal(row.decidedById, superAdmin.id);
    assert.equal(row.passwordHash, null); assert.equal(row.menuItems, null);
    assert.equal(await prisma.trialSignupMenuAsset.count({ where: { requestId: row.id } }), 0);
    const store = await prisma.restaurant.findUniqueOrThrow({ where: { id: row.restaurantId! } });
    const restaurantId = store.id;
    const after = await apiRequest(app.baseUrl, directory, admin);
    assert.equal(after.response.status, 200, JSON.stringify(after.data).slice(0, 500));
    const listed = after.data.restaurants.find((restaurant: { id: number }) => restaurant.id === restaurantId);
    assert.equal(listed?.name, pending.restaurantName);
    assert.equal(listed?.status, 'TRIAL');
    assert.equal(listed?.subscription.status, 'TESTE');
    assert.equal(listed?.monthlyOrderRevenue, 0);
    assert.equal(after.data.metrics.restaurantsTotal, before.data.metrics.restaurantsTotal + 1);
    assert.equal(after.data.metrics.restaurantsTrial, before.data.metrics.restaurantsTrial + 1);
    assert.equal(await prisma.order.count({ where: { restaurantId } }), 0);
    assert.equal(await prisma.restaurant.count({ where: { email: pending.email } }), 1);
    assert.equal(await prisma.user.count({ where: { restaurantId } }), 1);
    const owner = await prisma.user.findFirstOrThrow({ where: { restaurantId, role: 'ADMIN' } });
    assert.equal(owner.password, hash); assert.ok(owner.emailVerifiedAt);
    const subscriptions = await prisma.subscription.findMany({ where: { restaurantId } });
    assert.equal(subscriptions.length, 1); const [subscription] = subscriptions;
    assert.equal(subscription.status, 'TESTE'); assert.equal(subscription.plan, 'PREMIUM');
    assert.ok(row.decidedAt); assert.deepEqual(subscription.currentPeriodStart, row.decidedAt);
    assert.equal(row.trialDays, 15);
    assert.deepEqual(subscription.trialEndsAt, addBusinessDays(row.decidedAt, row.trialDays, 'America/Sao_Paulo'));
    assert.deepEqual(subscription.currentPeriodEnd, subscription.trialEndsAt);
    assert.equal(await prisma.invoice.count({ where: { restaurantId } }), 0);
    const cards = await prisma.$queryRaw<{total: number}[]>`SELECT count(*)::integer AS total FROM "PlatformBillingProfile" WHERE "restaurantId" = ${restaurantId}`;
    assert.equal(cards[0].total, 0);
    assert.equal(provider.mock.callCount(), gatewayReads);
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

  await t.test('recusa gratuita não provisiona loja, cobrança, mensagem de abertura ou estorno', async () => {
    const gatewayReads = provider.mock.callCount();
    const reject = () => decide(freeDenied.id, admin, 'REJECTED', 'Cadastro incompleto');
    for (const result of await Promise.all([reject(), reject()])) assert.equal(result.response.status, 200, JSON.stringify(result.data));
    const row = await prisma.restaurantSignupRequest.findUniqueOrThrow({where: {id: freeDenied.id}});
    assert.equal(row.rejectionReason, 'Cadastro incompleto'); assert.equal(row.status, 'REJECTED');
    assert.equal(row.restaurantId, null); assert.equal(row.refundStatus, null); assert.equal(row.refundNextAttemptAt, null);
    assert.equal(row.paymentReference, null); assert.equal(row.paidAt, null); assert.equal(row.passwordHash, null);
    assert.equal(await prisma.restaurant.count({where: {email: row.email}}), 0);
    assert.equal(await prisma.user.count({where: {email: row.email}}), 0);
    assert.equal(await prisma.salesLeadWhatsappOutbox.count({where: {deduplicationKey: 'RESTAURANT_OPENED:' + row.id}}), 0);
    const retry = await apiRequest(app.baseUrl, queue + '/' + row.id + '/refund-retry', admin, { method: 'POST' });
    assert.equal(retry.response.status, 409);
    assert.equal(provider.mock.callCount(), gatewayReads);
  });

  await t.test('aprovação de cadastro antigo já pago conserva a primeira fatura e a assinatura ativa', async () => {
    for (const result of await Promise.all([decide(prepaid.id, admin, 'APPROVED'), decide(prepaid.id, admin, 'APPROVED')])) {
      assert.equal(result.response.status, 200, JSON.stringify(result.data));
    }
    const row = await prisma.restaurantSignupRequest.findUniqueOrThrow({where: {id: prepaid.id}});
    assert.equal(row.trialDays, null); const restaurantId = row.restaurantId!;
    const subscription = await prisma.subscription.findUniqueOrThrow({where: {restaurantId}});
    assert.equal(subscription.status, 'ATIVA'); assert.equal(subscription.trialEndsAt, null);
    const invoices = await prisma.invoice.findMany({where: {restaurantId}});
    assert.equal(invoices.length, 1); assert.equal(invoices[0].status, 'PAGO'); assert.equal(invoices[0].total.toString(), '86.75');
    assert.deepEqual(invoices[0].paidAt, paidAt); assert.equal(invoices[0].paymentExternalId, prepaid.paymentReference);
  });

  await t.test('WhatsApp envia links públicos uma vez e só lembra de faturas vencidas que continuam em aberto', async (noticeTest) => {
    const request = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: pending.id } });
    const restaurantId = request.restaurantId!;
    const destination = '55' + pending.whatsapp;
    assert.equal(await prisma.salesLeadWhatsappOutbox.count({ where: { kind: 'RESTAURANT_OPENED' } }), 1);
    assert.equal(await currentOwnerWhatsappText('RESTAURANT_OPENED', 'RESTAURANT_OPENED:' + pending.id, '5511988887777'), null);
    assert.equal((await deliverPlatformWhatsappOutbox()).sent, 0);

    process.env.FRONTEND_URL = 'https://lojas.example.test';
    process.env.EVOLUTION_PLATFORM_API_URL = 'http://127.0.0.1:9';
    await prisma.platformWhatsappConnection.create({ data: {
      id: 1, status: 'CONNECTED', externalInstanceId: 'gastronexa-platform', instanceTokenCiphertext: 'synthetic-test',
      webhookSecretHash: 'a'.repeat(64),
    } });
    await prisma.salesLeadWhatsappConversation.update({ where: { phone: destination }, data: { automationMode: 'HUMAN' } });
    const deliveries: { number: string; text: string }[] = [];
    noticeTest.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.equal(url, 'http://127.0.0.1:9/message/sendText/gastronexa-platform');
      deliveries.push(JSON.parse(String(init.body)));
      return Response.json({ key: { id: 'notification-test-' + deliveries.length } });
    });
    assert.equal((await deliverPlatformWhatsappOutbox()).sent, 1);
    assert.equal(deliveries[0].number, destination);
    const store = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
    assert.ok(deliveries[0].text.includes('https://lojas.example.test/' + store.slug + '/team'));
    assert.ok(deliveries[0].text.includes('https://lojas.example.test/ativar/restaurante?acompanhar=1'));
    assert.ok(!deliveries[0].text.includes(portalKeyFor(request.id)));
    assert.ok(!deliveries[0].text.includes(request.email));
    assert.equal((await deliverPlatformWhatsappOutbox()).sent, 0);

    const createInvoice = (month: number, dueDate: Date) => prisma.invoice.create({ data: {
      restaurantId, month, year: 2050, monthlyFee: 86.75, total: 86.75, systemFees: 0, dueDate,
    } });
    const due = await createInvoice(1, new Date(Date.now() - 60_000));
    const settledBeforeSending = await createInvoice(2, new Date(Date.now() - 60_000));
    await createInvoice(3, new Date(Date.now() + 86_400_000));
    await queueDueInvoiceWhatsapp();
    assert.equal(await prisma.salesLeadWhatsappOutbox.count({ where: { kind: 'MONTHLY_INVOICE_DUE' } }), 0);
    await prisma.subscription.update({ where: { restaurantId }, data: { status: 'ATIVA', trialEndsAt: new Date(0) } });
    await Promise.all([queueDueInvoiceWhatsapp(), queueDueInvoiceWhatsapp()]);
    assert.equal(await prisma.salesLeadWhatsappOutbox.count({ where: { kind: 'MONTHLY_INVOICE_DUE' } }), 2);
    await prisma.invoice.update({ where: { id: settledBeforeSending.id }, data: { status: 'PAGO', paidAt: new Date() } });
    const clearThrottle = () => prisma.platformWhatsappConnection.update({ where: { id: 1 }, data: { nextAutomaticSendAt: null } });
    for (let attempt = 0; attempt < 2; attempt++) {
      await clearThrottle();
      await prisma.salesLeadWhatsappOutbox.updateMany({ where: { status: 'PENDING' }, data: { availableAt: new Date(0) } });
      await deliverPlatformWhatsappOutbox();
    }
    assert.equal(deliveries.length, 2);
    assert.equal(deliveries[1].number, destination);
    assert.match(deliveries[1].text, /mensalidade.*aberto/u);
    const notices = await prisma.salesLeadWhatsappOutbox.findMany({ where: { kind: 'MONTHLY_INVOICE_DUE' } });
    assert.equal(notices.find(n => n.deduplicationKey === 'MONTHLY_INVOICE_DUE:' + due.id)?.status, 'SENT');
    assert.equal(notices.find(n => n.deduplicationKey === 'MONTHLY_INVOICE_DUE:' + settledBeforeSending.id)?.status, 'SUPPRESSED');
    await prisma.restaurantSignupRequest.update({ where: { id: request.id }, data: { whatsappConsentAt: null } });
    await createInvoice(4, new Date(0));
    await queueDueInvoiceWhatsapp();
    assert.equal(await prisma.salesLeadWhatsappOutbox.count({ where: { kind: 'MONTHLY_INVOICE_DUE' } }), 2);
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
    const previous = list.data.requests.find((row: { id: string }) => row.id === denied.id);
    assert.equal(previous.refundStatus, 'REFUNDED'); assert.equal(previous.rejectionReason, 'Dados insuficientes');
  });
});
