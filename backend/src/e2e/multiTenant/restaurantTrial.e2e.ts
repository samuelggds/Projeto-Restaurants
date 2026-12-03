import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import nodemailer from 'nodemailer';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { trialMenuMedia } from '../../modules/restaurants/services/trialMenuMedia.js';
import { initialStorefronts } from '../../modules/restaurants/services/initialStorefronts.js';
import { issueMenuSession, menuOwnerKey } from '../../modules/restaurants/services/trialSignupCredentials.js';
import authTokenService from '../../modules/auth/services/AuthTokenService.js';
import { cleanExpiredTrialMenuImages } from '../../modules/restaurants/services/trialSignupMenuStore.js';
import { apiRequest, prisma, resetTenantE2EDatabase, runtimePrisma, startTenantTestApplication } from './tenantE2EHarness.js';

after(async () => {
  await prisma.$disconnect();
  await runtimePrisma.$disconnect();
});

test('duas contas inéditas leem suas fotos e abrem lojas mesmo com endereços semelhantes a cadastros existentes', async (t) => {
  await resetTenantE2EDatabase();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const staff = await prisma.user.create({ data: { name: 'Superadmin', role: 'SUPER_ADMIN', email: 'operador@example.test', password: 'teste' } });
  const admin = authTokenService.createAccessToken(staff);
  await prisma.user.create({ data: { name: 'Cliente', role: 'CLIENTE', email: 'VilAxPizza@example.test', password: 'teste' } });
  await prisma.restaurant.create({ data: { name: 'Loja anterior', slug: 'loja-anterior', email: 'MesaxDois@example.test' } });
  await prisma.platformPlan.create({data: {code: 'BASICO', name: 'Entrada', description: 'Entrada', features: [], monthlyFee: 79.9, trialDays: 7}});
  const image = 'data:image/webp;base64,UklGRg==';
  const illustration = 'data:image/webp;base64,Z2VuZXJhdGVk';
  const generator = t.mock.method(trialMenuMedia, 'generate', async () => illustration);
  const provider = t.mock.method(trialMenuMedia, 'extract', async () => [
    { name: 'Pizza da casa', description: 'Com queijo', category: 'Pizzas', price: 35, image, confidence: 1, uncertainFields: [] },
  ]);
  const post = (path: string, json: Record<string, unknown>) => apiRequest(app.baseUrl, '/restaurant-trials/' + path, undefined, {method: 'POST', json});
  const preview = (menuToken: string) => post('menu-preview', { menuToken, photoMode: 'menu', imageDataUrl: image });
  for (const email of ['vilaxpizza@example.test', 'mesaxdois@example.test']) {
    const token = issueMenuSession(email, randomUUID()).menuToken;
    const existing = await preview(token);
    assert.equal(existing.response.status, 409); assert.equal(existing.data.code, 'TRIAL_EMAIL_IN_USE');
  }
  assert.equal(provider.mock.callCount(), 0);
  const signups: { email: string; menuToken: string; id: string; manualPhoto: string }[] = [];
  for (const email of ['vila_pizza@example.test', 'mesa_dois@example.test']) {
    const menuToken = issueMenuSession(email, randomUUID()).menuToken;
    const result = await preview(menuToken);
    assert.equal(result.response.status, 200, `${email} deveria poder ler a foto: ${JSON.stringify(result.data)}`);
    const { name, description, category, price, imageId } = result.data.items[0];
    assert.equal(imageId, null);
    assert.equal(result.data.items[0].image, null);
    const generated = await post('menu-image', { menuToken, name, description });
    assert.equal(generated.response.status, 200, JSON.stringify(generated.data));
    assert.deepEqual(generator.mock.calls.at(-1)?.arguments, [{ name, description }]);
    const background = signups.length === 0 ? '#fc8531' : '#71bf69';
    const jpeg = await sharp({ create: { width: 160, height: 120, channels: 3, background } }).jpeg().toBuffer();
    const upload = { menuToken, image: 'data:image/jpeg;base64,' + jpeg.toString('base64') };
    const manual = await post('menu/upload-photo', upload);
    assert.equal(manual.response.status, 200, JSON.stringify(manual.data));
    assert.match(manual.data.image, /^data:image\/webp;base64,/u);
    assert.deepEqual((await post('menu/upload-photo', upload)).data, manual.data);
    const menuItems = [
      { name, description, category, price, imageId: generated.data.imageId },
      { name: 'Pizza artesanal', description: 'Foto da cozinha', category, price: 42, imageId: manual.data.imageId },
    ];
    const storefront = { coverImageId: manual.data.imageId, logoImageId: generated.data.imageId,
      banners: signups.length === 0 ? [
        { title: 'Pizza da casa', highlight: 'Forno a lenha', description: 'Feita na hora', imageId: generated.data.imageId, templateIndex: 0 },
        { title: 'Destaque da cozinha', templateIndex: 1 },
        { title: 'Nosso salão' },
      ] : [] };
    const registered = await post('requests', { email, menuToken, menuItems, storefront, restaurantName: 'Loja nova', ownerName: 'Dona da loja',
      password: 'PizzaDaCasa!234', whatsapp: '11999990000', category: 'PIZZARIA', plan: 'BASICO', quotedMonthlyFee: 79.9, quotedTrialDays: 7 });
    assert.equal(registered.response.status, 201, JSON.stringify(registered.data));
    signups.push({ email, menuToken, id: registered.data.requestId, manualPhoto: manual.data.image });
  }
  const approvals = await Promise.all(signups.map(({ id }) =>
    apiRequest(app.baseUrl, '/super-admin/signup-requests/' + id, admin, { method: 'PATCH', json: {decision: 'APPROVED'} }),
  ));
  for (const approved of approvals) {
    assert.equal(approved.response.status, 200, JSON.stringify(approved.data));
  }
  const stores = await prisma.restaurant.findMany({where: {email: {in: signups.map(({email}) => email)}}});
  assert.deepEqual(stores.map(store => store.slug).sort(), ['loja-nova', 'loja-nova-2']);
  assert.notEqual(signups[0].manualPhoto, signups[1].manualPhoto);
  for (const {email, menuToken, manualPhoto} of signups) {
    const store = await prisma.restaurant.findUniqueOrThrow({where: {email}});
    assert.equal(store.coverImage, manualPhoto);
    assert.equal(store.logo, illustration);
    const banners = await prisma.banner.findMany({where: {restaurantId: store.id}, orderBy: {position: 'asc'},
      select: {title: true, highlight: true, description: true, image: true, position: true, active: true}});
    assert.deepEqual(banners, email === signups[0].email ? [
      { title: 'Pizza da casa', highlight: 'Forno a lenha', description: 'Feita na hora', image: illustration, position: 0, active: true },
      { title: 'Destaque da cozinha', highlight: null, description: null, image: initialStorefronts.PIZZARIA.banners[1].image, position: 1, active: true },
      { title: 'Nosso salão', highlight: null, description: null, image: manualPhoto, position: 2, active: true },
    ] : []);
    const photos = await prisma.product.findMany({ where: { restaurantId: store.id }, select: { name: true, image: true } });
    assert.deepEqual(new Map(photos.map((row) => [row.name, row.image])), new Map([
      ['Pizza da casa', illustration],
      ['Pizza artesanal', manualPhoto],
    ]));
    // Case-folding still recognizes the same literal address after approval.
    await prisma.restaurant.update({where: {id: store.id}, data: {email: email.toUpperCase()}});
    await prisma.user.update({where: {email}, data: {email: email.toUpperCase()}});
    const existing = await preview(menuToken);
    assert.equal(existing.response.status, 409); assert.equal(existing.data.code, 'TRIAL_EMAIL_IN_USE');
    const status = () => post('status', {email, menuToken});
    const adminPath = (await status()).data.adminPath;
    assert.equal(adminPath.split('/').slice(0, 3).join('/'), '/' + store.slug + '/admin');
    const otherStore = stores.find(other => other.id !== store.id)!;
    const crossTenant = await apiRequest(app.baseUrl, '/admin-portal/' + otherStore.slug + '/exchange', undefined, {
      method: 'POST', json: { key: adminPath.split('/').at(-1) },
    });
    assert.equal(crossTenant.response.status, 404);
    const entry = await apiRequest(app.baseUrl, '/admin-portal/' + store.slug + '/exchange', undefined, {
      method: 'POST', json: { key: adminPath.split('/').at(-1) },
    });
    assert.equal(entry.response.status, 200);
    assert.equal((await apiRequest(app.baseUrl, '/settings', entry.data.grant)).response.status, 401);
    // A different owner address no longer authorizes delivery of the private portal link.
    await prisma.restaurant.update({where: {id: store.id}, data: {email: email.replace(/[_%]/u, 'z')}});
    const changed = await status();
    assert.equal(changed.response.status, 200);
    assert.equal(changed.data.adminPath, undefined);
    assert.equal(changed.data.trialEndsAt, undefined);
  }
  assert.equal(provider.mock.callCount(), 2);
  const duplicateOwner = await prisma.restaurantSignupRequest.create({data: {
    id: randomUUID(), email: signups[0].email, category: 'PIZZARIA', plan: 'BASICO', trialDays: 7,
    monthlyFee: 79.9, status: 'PENDING', restaurantName: 'Loja nova', ownerName: 'Mesma conta',
    whatsapp: '11999990000', passwordHash: await bcrypt.hash('PizzaDaCasa!234', 4),
  }});
  assert.equal((await apiRequest(app.baseUrl, '/super-admin/signup-requests/' + duplicateOwner.id,
    admin, {method: 'PATCH', json: {decision: 'APPROVED'}})).response.status, 409);
  assert.equal(await prisma.restaurant.count({where: {name: 'Loja nova'}}), 2);
  // The current public form rejects '%', but historic accounts and verified sessions
  // are still compared literally in menu availability and administrative decisions.
  const historical = 'mesa%dois@example.test';
  const registrationId = randomUUID();
  const historicalToken = issueMenuSession(historical, registrationId).menuToken;
  assert.equal((await preview(historicalToken)).response.status, 200);
  await prisma.restaurantSignupRequest.create({data: {id: registrationId, email: historical, category: 'PIZZARIA',
    plan: 'BASICO', trialDays: 7, monthlyFee: 79.9, status: 'PENDING', restaurantName: 'Loja histórica',
    ownerName: 'Dona da loja', whatsapp: '11999990000', passwordHash: await bcrypt.hash('PizzaDaCasa!234', 4)}});
  assert.equal((await apiRequest(app.baseUrl, '/super-admin/signup-requests/' + registrationId, admin, {method: 'PATCH', json: {decision: 'APPROVED'}})).response.status, 200);
  await prisma.user.update({where: {email: historical}, data: {email: historical.toUpperCase()}});
  await prisma.restaurant.update({where: {email: historical}, data: {email: historical.toUpperCase()}});
  const exists = await preview(historicalToken);
  assert.equal(exists.response.status, 409); assert.equal(exists.data.code, 'TRIAL_EMAIL_IN_USE');
  assert.equal(provider.mock.callCount(), 3);
});

test('o endereço anterior resolve somente o novo slug e continua reservado à mesma loja', async (t) => {
  await resetTenantE2EDatabase();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const id = randomUUID();
  const alias = 'cafe-do-centro-' + id.replaceAll('-', '').slice(0, 16);
  const legacy = await prisma.restaurant.create({data: {
    name: 'Café do Centro', slug: alias, email: 'cafe@example.test',
  }});
  await prisma.restaurantSignupRequest.create({ data: {id, status: 'PENDING', email: legacy.email,
    ownerName: 'Maria', restaurantName: legacy.name, whatsapp: '11999990000',
    category: 'RESTAURANTE', plan: 'BASICO', monthlyFee: 79.9, trialDays: 7,
  }});
  // During the rolling deploy an older API can still publish the previous slug format.
  await runtimePrisma.restaurantSignupRequest.update({where: {id}, data: {status: 'APPROVED', restaurantId: legacy.id}});
  const original = await prisma.restaurant.findUniqueOrThrow({where: {id: legacy.id}});
  assert.equal(original.slug, 'cafe-do-centro');
  const other = await prisma.restaurant.create({data: {
    name: 'Outra loja', slug: 'outra-loja', email: 'outra@example.test',
  }});
  const resolve = (slug: string) => apiRequest(app.baseUrl, '/restaurants/legacy-slugs/' + slug);
  const result = await resolve(alias);
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.data, {slug: original.slug});
  for (const path of [original.slug, other.slug, 'loja-0000000000000000']) {
    const unknown = await resolve(path);
    assert.equal(unknown.response.status, 200);
    assert.deepEqual(unknown.data, {slug: null});
  }
  await assert.rejects(prisma.restaurant.update({where: {id: other.id}, data: {slug: alias}}), {code: 'P2002'});
  await assert.rejects(prisma.restaurant.create({data: {
    name: 'Loja nova', slug: alias, email: 'nova@example.test',
  }}), {code: 'P2002'});
  assert.deepEqual((await resolve(alias)).data, {slug: original.slug});
});

test('o cadastro verificado solicita abertura gratuita, preserva o prazo ofertado e aguarda aprovação mesmo com autoativação desabilitada', async (t) => {
  await resetTenantE2EDatabase();
  await prisma.platformSettings.create({
    data: { id: 1, allowRestaurantSignup: false, requireManualApproval: true },
  });
  await prisma.platformPlan.create({
    data: { code: 'BASICO', name: 'Entrada', description: 'Plano público', features: [], monthlyFee: 79.9, trialDays: 0 },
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
  const availability = await apiRequest(app.baseUrl, '/restaurant-trials/availability');
  assert.deepEqual(availability.data, { available: true, manualApproval: true });
  const changed = await post('/restaurant-trials/requests', { ...payload, quotedMonthlyFee: 5 });
  assert.equal(changed.response.status, 409);
  assert.equal(changed.data.code, 'TRIAL_PLAN_CHANGED');
  assert.equal((await post('/restaurant-trials/activate', { ...payload, quotedTrialDays: 15 })).response.status, 409);
  assert.equal((await post('/restaurant-trials/activate', { ...payload, quotedTrialDays: undefined })).response.status, 409);
  assert.equal(await prisma.restaurantSignupRequest.count(), 0);
  const attempts = await Promise.all([post('/restaurant-trials/requests', payload), post('/restaurant-trials/activate', payload)]);
  assert.deepEqual(attempts.map((a) => a.response.status).sort(), [200, 201], JSON.stringify(attempts.map((a) => a.data.error)));
  assert.equal(attempts[0].data.requestId, attempts[1].data.requestId);
  assert.deepEqual(Object.keys(attempts[0].data).sort(), ['expiresAt','menuToken','monthlyFee','plan','requestId','status','trialDays']);
  assert.equal(attempts[0].data.status, 'PENDING');
  assert.equal(attempts[0].data.trialDays, 7);
  assert.equal(attempts[0].data.plan, 'BASICO');
  assert.equal(attempts[0].data.monthlyFee, 79.9);
  const row = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: attempts[0].data.requestId } });
  assert.equal(row.email, email);
  assert.equal(row.category, 'PADARIA');
  assert.equal(row.whatsappConsentAt, null);
  assert.equal(Number(row.monthlyFee), 79.9);
  assert.ok(await bcrypt.compare(payload.password, row.passwordHash!));
  assert.equal(row.paidAt, null);
  assert.equal(row.checkoutUrl, null);
  assert.equal(row.paymentReference, null);
  assert.equal(row.trialDays, 7);
  assert.equal(row.decidedAt, null);
  assert.equal(row.restaurantId, null);
  assert.equal(row.menuItems, null);
  assert.equal(await prisma.restaurant.count(), 0);
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.subscription.count(), 0);
  assert.equal(await prisma.invoice.count(), 0);
  const replay = await post('/restaurant-trials/activate', { ...payload, plan: 'PREMIUM', quotedTrialDays: undefined });
  assert.equal(replay.response.status, 200);
  assert.equal(replay.data.plan, 'BASICO');
  assert.equal(replay.data.trialDays, 7);
});

test('o cadastro guarda o cardápio revisado e suas fotos até a decisão, com cotas, expiração e isolamento por e-mail', async (t) => {
  await resetTenantE2EDatabase();
  const browserGrants = await prisma.$queryRaw`
    SELECT grant_row.privilege_type
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) grant_row
    LEFT JOIN pg_roles r ON r.oid = grant_row.grantee
    WHERE c.oid IN ('"TrialSignupMenuAsset"'::regclass, '"RestaurantSignupRequest"'::regclass)
      AND (grant_row.grantee = 0 OR r.rolname IN ('anon', 'authenticated'))`;
  assert.deepEqual(browserGrants, []);
  await prisma.platformSettings.create({ data: { id: 1, allowRestaurantSignup: true, requireManualApproval: false } });
  await prisma.platformPlan.create({
    data: { code: 'PREMIUM', name: 'Avançado', description: 'Plano público', features: [], monthlyFee: 149.9, trialDays: 7 },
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
    apiRequest(app.baseUrl, '/restaurant-trials/' + route, undefined, {
      method: 'POST', json, headers: { 'x-forwarded-for': '192.0.2.22' },
    });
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
  assert.equal(preview.data.items[0].image, null);
  assert.equal(preview.data.items[0].imageId, null);
  assert.equal(await prisma.trialSignupMenuAsset.count(), 0);
  assert.equal(extracted.mock.callCount(), 1);
  const first = await post('menu-image', input);
  assert.equal(first.response.status, 200, JSON.stringify(first.data));
  const renewed = await session(email);
  const replay = await post('menu-image', { ...input, menuToken: renewed });
  assert.deepEqual(replay.data, first.data);
  assert.equal(generated.mock.callCount(), 1);

  const variantInput = { ...input, menuToken: renewed, variationId: randomUUID() };
  const variation = await post('menu-image', variantInput);
  assert.equal(variation.response.status, 200);
  assert.notEqual(variation.data.imageId, first.data.imageId);
  assert.deepEqual((await post('menu-image', variantInput)).data, variation.data);
  assert.equal(generated.mock.callCount(), 2);

  const ownerCounter = 'trialmenu:generate:' + menuOwnerKey(email);
  await prisma.$executeRaw`UPDATE "RuntimeRateLimit" SET "totalHits" = 99 WHERE "key" = ${ownerCounter}`;
  assert.equal((await post('menu-image', { ...input, menuToken: renewed, name: 'Prato número cem' })).response.status, 200);
  assert.equal((await post('menu-image', { ...input, menuToken: renewed, name: 'Outro prato' })).response.status, 429);
  await prisma.$executeRaw`UPDATE "RuntimeRateLimit" SET "totalHits" = 120 WHERE "key" = 'trialmenu:generate:global'`;
  assert.equal((await post('menu-image', { ...input, menuToken: otherToken, name: 'Outro prato' })).response.status, 429);
  assert.equal(generated.mock.callCount(), 3);
  const product = { name: 'Risoto do chef', category: 'Pratos à la carte', description: 'Com funghi', price: 38.5, imageId: variation.data.imageId };
  const payload = { email, menuToken: renewed, restaurantName: 'Cantina Teste', ownerName: 'Chef Teste', password: 'Risoto20!Caseiro',
    whatsapp: '11999999999', category: 'RESTAURANTE', plan: 'PREMIUM', quotedMonthlyFee: 149.9, quotedTrialDays: 15,
    menuItems: [product, { ...product, name: 'Risoto da casa', imageId: first.data.imageId }, { ...product, name: 'Sopa', imageId: null }] };
  assert.equal((await post('requests', { ...payload, email: other, menuToken })).response.status, 401);
  const foreign = await post('requests', { ...payload, email: other, menuToken: otherToken });
  assert.equal(foreign.response.status, 409);
  assert.equal(foreign.data.code, 'TRIAL_MENU_IMAGE_UNAVAILABLE');
  const otherCover = await post('requests', { ...payload, menuItems: undefined, email: other, menuToken: otherToken,
    storefront: { coverImageId: variation.data.imageId } });
  assert.equal(otherCover.response.status, 409);
  assert.equal(otherCover.data.code, 'TRIAL_MENU_IMAGE_UNAVAILABLE');
  assert.equal(await prisma.restaurantSignupRequest.count(), 0);
  assert.equal(await prisma.restaurant.count(), 0);
  assert.equal(await prisma.product.count(), 0);
  const expired = randomUUID();
  await prisma.$executeRaw`INSERT INTO "TrialSignupMenuAsset" ("id","ownerKey","image","expiresAt")
    VALUES (${expired}::uuid, ${menuOwnerKey(email)}, ${image}, now() - interval '1 second')`;
  assert.equal((await post('requests', { ...payload, menuItems: [{ ...product, imageId: expired }] })).response.status, 409);
  assert.equal(await cleanExpiredTrialMenuImages(), 1);
  const cover = await prisma.trialSignupMenuAsset.create({data: {
    id: randomUUID(), ownerKey: menuOwnerKey(email), image, expiresAt: new Date(Date.now() + 120_000),
  }});
  const storefront = { coverImageId: cover.id, banners: [{title: 'Boas-vindas'}] };
  const consented = { ...payload, whatsappNotifications: true, storefront };
  const responses = await Promise.all([post('requests', consented), post('requests', consented)]);
  assert.deepEqual(responses.map((r) => r.response.status).sort(), [200, 201], JSON.stringify(responses.map((r) => r.data.error)));
  assert.equal(responses[0].data.requestId, responses[1].data.requestId);
  const requestId = responses[0].data.requestId as string;
  const request = await prisma.restaurantSignupRequest.findUniqueOrThrow({ where: { id: requestId } });
  assert.equal(request.status, 'PENDING');
  assert.equal(request.trialDays, 15);
  assert.ok(request.whatsappConsentAt);
  assert.deepEqual(request.menuItems, payload.menuItems);
  assert.deepEqual(request.storefront, storefront);
  assert.equal(await prisma.restaurant.count(), 0);
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.subscription.count(), 0);
  await prisma.trialSignupMenuAsset.updateMany({ where: { requestId }, data: { expiresAt: new Date(0) } });
  assert.equal(await cleanExpiredTrialMenuImages(), 0);
  const kept = await prisma.trialSignupMenuAsset.findMany({ where: { requestId } });
  assert.deepEqual(kept.map((asset) => asset.id).sort(), [first.data.imageId, variation.data.imageId, cover.id].sort());
  assert.ok(kept.every((asset) => asset.image === image));
  const anotherCode = await session(email);
  const repeat = await post('requests', { ...payload, menuToken: anotherCode, plan: 'BASICO', quotedMonthlyFee: 79.9, quotedTrialDays: 7 });
  assert.equal(repeat.response.status, 200);
  assert.equal(repeat.data.requestId, requestId);
  assert.equal(repeat.data.plan, 'PREMIUM');
  assert.equal(repeat.data.monthlyFee, 149.9);
  assert.equal(repeat.data.trialDays, 15);
  assert.equal((await post('menu-image', { ...input, menuToken: anotherCode })).response.status, 409);
});

test('aprovação revalida as fotos da vitrine por solicitação e titular e preserva o cardápio modelo', async (t) => {
  await resetTenantE2EDatabase();
  const app = await startTenantTestApplication();
  t.after(() => app.close());
  const staff = await prisma.user.create({ data: {name: 'Superadmin', role: 'SUPER_ADMIN', email: 'revisao@example.test', password: 'fixture'} });
  const token = authTokenService.createAccessToken(staff);
  const owner = 'dona@example.test';
  const logoId = randomUUID();
  const bannerId = randomUUID();
  const request = await prisma.restaurantSignupRequest.create({data: {
    id: randomUUID(), email: owner, restaurantName: 'Açaí do Sul', ownerName: 'Dona', whatsapp: '11999999999',
    category: 'ACAITERIA', plan: 'BASICO', monthlyFee: 79.9, trialDays: 7, passwordHash: 'test-only', status: 'PENDING',
    storefront: {logoImageId: logoId, banners: [{title: 'Açaí com paçoca', imageId: bannerId}]},
  }});
  const approve = () => apiRequest(app.baseUrl, '/super-admin/signup-requests/' + request.id, token,
    {method: 'PATCH', json: {decision: 'APPROVED'}});
  const ownerKey = menuOwnerKey(owner);
  await prisma.trialSignupMenuAsset.createMany({data: [
    {id: logoId, ownerKey, image: 'logo', expiresAt: new Date(0), requestId: request.id},
    {id: bannerId, ownerKey: menuOwnerKey('outra@example.test'), image: 'banner', expiresAt: new Date(0), requestId: request.id},
  ]});
  assert.equal((await approve()).response.status, 409);
  assert.equal(await prisma.restaurant.count(), 0);
  assert.equal(await prisma.user.count({where: {role: 'ADMIN'}}), 0);
  assert.equal((await prisma.restaurantSignupRequest.findUniqueOrThrow({where: {id: request.id}})).status, 'PENDING');

  await prisma.trialSignupMenuAsset.update({where: {id: bannerId}, data: {ownerKey, requestId: null}});
  assert.equal((await approve()).response.status, 409);
  assert.equal(await prisma.restaurant.count(), 0);
  await prisma.trialSignupMenuAsset.update({where: {id: bannerId}, data: {requestId: request.id}});
  const result = await approve();
  assert.equal(result.response.status, 200, JSON.stringify(result.data));
  const store = await prisma.restaurant.findUniqueOrThrow({where: {email: owner}});
  assert.equal(store.logo, 'logo');
  assert.equal(store.coverImage, initialStorefronts.ACAITERIA.coverImage);
  assert.ok(await prisma.product.count({where: {restaurantId: store.id}}) > 0);
  assert.equal((await prisma.banner.findFirstOrThrow({where: {restaurantId: store.id}})).image, 'banner');
  assert.equal(await prisma.trialSignupMenuAsset.count({where: {requestId: request.id}}), 0);
  assert.equal((await prisma.restaurantSignupRequest.findUniqueOrThrow({where: {id: request.id}})).storefront, null);
});
