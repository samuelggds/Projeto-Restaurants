import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { trialMenuMedia } from '../../modules/restaurants/services/trialMenuMedia.js';
import { menuOwnerKey } from '../../modules/restaurants/services/trialSignupCredentials.js';
import { cleanExpiredTrialMenuImages } from '../../modules/restaurants/services/trialSignupMenuStore.js';
import { apiRequest, prisma, resetTenantE2EDatabase, runtimePrisma, startTenantTestApplication } from './tenantE2EHarness.js';

after(async () => {
  await prisma.$disconnect();
  await runtimePrisma.$disconnect();
});

test('ativação pública cria uma única loja, exige e-mail, preserva a escolha do ramo e permite login pelo portal', async (t) => {
  await resetTenantE2EDatabase();
  await prisma.platformSettings.create({
    data: { id: 1, allowRestaurantSignup: true, requireManualApproval: false },
  });
  await prisma.platformPlan.create({
    data: { code: 'BASICO', name: 'Entrada', description: 'Plano público', features: [], monthlyFee: 79.9, trialDays: 7 },
  });
  process.env.SMTP_HOST = 'test.invalid';
  process.env.SMTP_USER = 'teste@example.test';
  process.env.SMTP_PASS = 'only-for-tests';
  process.env.SMTP_AUTH_TYPE = 'basic';
  process.env.MFA_REQUIRED_ROLES = 'ADMIN';
  let code = '';
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (mail: { text: string }) => {
      code = mail.text.match(/\b\d{6}\b/u)?.[0] || '';
      return { accepted: [email], rejected: [], messageId: 'offline' };
    },
  }));
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const post = (path: string, json: Record<string, unknown>) =>
    apiRequest(app.baseUrl, path, undefined, { method: 'POST', json });
  const email = 'chef@example.test';
  const issued = await post('/restaurant-trials/challenge', { email });
  assert.equal(issued.response.status, 200);
  assert.match(code, /^\d{6}$/u);
  assert.equal(await prisma.restaurant.count(), 0);
  const payload = {
    email, challenge: issued.data.challenge, code, restaurantName: 'Padaria do Teste',
    ownerName: 'Chef Teste', password: 'PaoComGeleia20!', whatsapp: '11999999999', category: 'PADARIA',
    plan: 'BASICO', quotedMonthlyFee: 79.9, quotedTrialDays: 7,
  };
  const attempts = await Promise.all([post('/restaurant-trials/activate', payload), post('/restaurant-trials/activate', payload)]);
  assert.deepEqual(attempts.map((a) => a.response.status).sort(), [200, 201], JSON.stringify(attempts.map((a) => a.data.error)));
  assert.deepEqual(attempts[0].data, attempts[1].data);
  const { adminPath, menuPath } = attempts[0].data;
  const slug = menuPath.slice(1);
  const key = adminPath.split('/').at(-1);
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { email }, include: { settings: true, subscription: true, products: true, users: true },
  });
  assert.equal(restaurant.users.length, 1);
  assert.equal(restaurant.users[0].role, 'ADMIN');
  assert.ok(restaurant.users[0].emailVerifiedAt);
  assert.equal(restaurant.settings?.isOpenForOrders, false);
  assert.equal(restaurant.subscription?.status, 'TESTE');
  assert.equal(await prisma.invoice.count(), 0);
  assert.equal(await prisma.order.count(), 0);
  assert.ok(restaurant.products.length > 1 && restaurant.products.every((p) => p.image && p.restaurantId === restaurant.id));
  const exchanged = await post(`/admin-portal/${slug}/exchange`, { key });
  assert.equal(exchanged.response.status, 200);
  assert.equal(exchanged.data.restaurantId, restaurant.id);
  const login = await post('/auth/login', { email, password: payload.password, restaurantSlug: slug });
  assert.equal(login.response.status, 200);
  assert.equal(login.data.mfaRequired, true);
  assert.ok(!login.data.token);
  const verified = await post('/auth/login/verify-2fa', { mfaToken: login.data.mfaToken, code });
  assert.equal(verified.response.status, 200);
  assert.equal(verified.data.user.restaurantId, restaurant.id);
  assert.match(verified.response.headers.get('set-cookie') ?? '', /HttpOnly/iu);
  const settings = await apiRequest(app.baseUrl, '/settings', verified.data.token);
  assert.equal(settings.response.status, 200);
});

test('o cardápio revisado é criado na ativação, com fotos privadas, cotas compartilhadas e recuperação de repetições', async (t) => {
  await resetTenantE2EDatabase();
  const browserGrants = await prisma.$queryRaw`
    SELECT grant_row.privilege_type
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) grant_row
    LEFT JOIN pg_roles r ON r.oid = grant_row.grantee
    WHERE c.oid = '"TrialSignupMenuAsset"'::regclass
      AND (grant_row.grantee = 0 OR r.rolname IN ('anon', 'authenticated'))`;
  assert.deepEqual(browserGrants, []);
  await prisma.platformSettings.create({ data: { id: 1, allowRestaurantSignup: true, requireManualApproval: false } });
  await prisma.platformPlan.create({
    data: { code: 'BASICO', name: 'Entrada', description: 'Plano público', features: [], monthlyFee: 79.9, trialDays: 7 },
  });
  process.env.SMTP_HOST = 'test.invalid';
  process.env.SMTP_USER = 'teste@example.test';
  process.env.SMTP_PASS = 'only-for-tests';
  process.env.SMTP_AUTH_TYPE = 'basic';
  const codes = new Map<string, string>();
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (mail: { to: string; text: string }) => {
      codes.set(mail.to, mail.text.match(/\b\d{6}\b/u)![0]);
    },
  }));
  const image = 'data:image/webp;base64,UklGRg==';
  const generated = t.mock.method(trialMenuMedia, 'generate', async () => image);
  const extracted = t.mock.method(trialMenuMedia, 'extract', async () => [
    { name: 'Risoto', description: null, category: 'Pratos', price: null, image, confidence: 0.9, uncertainFields: ['price'] },
  ]);
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const post = (route: string, json: Record<string, unknown>) =>
    apiRequest(app.baseUrl, '/restaurant-trials/' + route, undefined, { method: 'POST', json });
  async function session(email: string) {
    const issued = await post('challenge', { email });
    assert.equal(issued.response.status, 200);
    const confirmed = await post('menu-session', { email, challenge: issued.data.challenge, code: codes.get(email) });
    assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.data));
    return confirmed.data.menuToken as string;
  }
  const email = 'menu-chef@example.test';
  const other = 'menu-outro@example.test';
  const menuToken = await session(email);
  const otherToken = await session(other);
  const input = { menuToken, name: 'Risoto da casa', description: 'Com funghi' };
  const preview = await post('menu-preview', { menuToken, photoMode: 'menu', imageDataUrl: image });
  assert.equal(preview.response.status, 200);
  assert.equal(preview.data.items[0].price, null);
  assert.ok(preview.data.items[0].imageId);
  assert.equal(extracted.mock.callCount(), 1);
  const first = await post('menu-image', input);
  assert.equal(first.response.status, 200, JSON.stringify(first.data));
  const renewed = await session(email);
  const replay = await post('menu-image', { ...input, menuToken: renewed });
  assert.deepEqual(replay.data, first.data);
  assert.equal(generated.mock.callCount(), 1);

  const ownerCounter = 'trialmenu:generate:' + menuOwnerKey(email);
  await prisma.$executeRaw`UPDATE "RuntimeRateLimit" SET "totalHits" = 24 WHERE "key" = ${ownerCounter}`;
  assert.equal((await post('menu-image', { ...input, menuToken: renewed, name: 'Outro prato' })).response.status, 429);
  await prisma.$executeRaw`UPDATE "RuntimeRateLimit" SET "totalHits" = 120 WHERE "key" = 'trialmenu:generate:global'`;
  assert.equal((await post('menu-image', { ...input, menuToken: otherToken, name: 'Outro prato' })).response.status, 429);
  assert.equal(generated.mock.callCount(), 1);
  const product = { name: 'Risoto do chef', category: 'Pratos à la carte', description: 'Com funghi', price: 38.5, imageId: first.data.imageId };
  const payload = { email, menuToken: renewed, restaurantName: 'Cantina Teste', ownerName: 'Chef Teste', password: 'Risoto20!Caseiro',
    whatsapp: '11999999999', category: 'RESTAURANTE', plan: 'BASICO', quotedMonthlyFee: 79.9, quotedTrialDays: 7,
    menuItems: [product, { ...product, name: 'Risoto da foto', imageId: preview.data.items[0].imageId }, { ...product, name: 'Sopa', imageId: null }] };
  assert.equal((await post('activate', { ...payload, email: other, menuToken })).response.status, 401);
  const foreign = await post('activate', { ...payload, email: other, menuToken: otherToken });
  assert.equal(foreign.response.status, 409);
  assert.equal(foreign.data.code, 'TRIAL_MENU_IMAGE_UNAVAILABLE');
  assert.equal(await prisma.restaurant.count(), 0);
  assert.equal(await prisma.product.count(), 0);
  const expired = randomUUID();
  await prisma.$executeRaw`INSERT INTO "TrialSignupMenuAsset" ("id","ownerKey","image","expiresAt")
    VALUES (${expired}::uuid, ${menuOwnerKey(email)}, ${image}, now() - interval '1 second')`;
  assert.equal((await post('activate', { ...payload, menuItems: [{ ...product, imageId: expired }] })).response.status, 409);
  assert.equal(await cleanExpiredTrialMenuImages(), 1);
  const responses = await Promise.all([post('activate', payload), post('activate', payload)]);
  assert.deepEqual(responses.map((r) => r.response.status).sort(), [200, 201], JSON.stringify(responses.map((r) => r.data.error)));
  assert.deepEqual(responses[0].data, responses[1].data);
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { email },
    include: { products: { orderBy: { name: 'asc' } }, categories: true, users: true, subscription: true } });
  assert.equal(restaurant.products.length, 3);
  assert.deepEqual(restaurant.products.map((p) => [p.name, Number(p.price), p.image]), [
    ['Risoto da foto', 38.5, image], ['Risoto do chef', 38.5, image], ['Sopa', 38.5, null],
  ]);
  assert.deepEqual(restaurant.categories.map((c) => c.name), ['Pratos à la carte']);
  assert.equal(restaurant.users.length, 1);
  assert.equal(restaurant.subscription?.status, 'TESTE');
  assert.equal((await post('menu-image', input)).response.status, 409);
  assert.deepEqual(await prisma.$queryRaw`SELECT id FROM "TrialSignupMenuAsset"`, []);
});
