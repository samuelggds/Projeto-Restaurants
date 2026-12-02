import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import sharp from 'sharp';
import prisma from '../../../config/prisma.js';
import { trialMenuMedia } from '../services/trialMenuMedia.js';
import { codeFor, issueChallenge, issueMenuSession, menuOwnerKey } from '../services/trialSignupCredentials.js';
import { trialMenuStore } from '../services/trialSignupMenuStore.js';
import publicTrialRoutes from './PublicRestaurantTrialRoutes.js';

test('a API de cadastro exige o código para IA, separa tokens e impede campos de imagem arbitrários', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'verified-trial-menu-route-tests-only';
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  let exists = false;
  const originalQuery = prisma.$queryRaw;
  Reflect.set(prisma, '$queryRaw', async () => [{ used: exists }]);
  t.after(() => { Reflect.set(prisma, '$queryRaw', originalQuery); });
  const provider = t.mock.method(trialMenuMedia, 'generate', async () => { throw new Error('IA não deveria ser acionada'); });
  const app = express();
  app.use(express.json());
  app.use('/restaurant-trials', publicTrialRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/restaurant-trials/`;
  const post = (path: string, data: Record<string, unknown>) => fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const email = 'revisao@example.test';
  const id = '364b1207-afa3-45b5-bf12-e2ca6ce59482';
  const challenge = issueChallenge(email, id);
  const code = codeFor(id);
  assert.equal((await post('menu-session', { email, challenge, code: String((Number(code) + 1) % 1_000_000).padStart(6, '0') })).status, 400);
  const session = await post('menu-session', { email, challenge, code });
  assert.equal(session.status, 200);
  assert.equal(session.headers.get('cache-control'), 'no-store');
  const { menuToken, expiresAt } = await session.json();
  assert.ok(Date.parse(expiresAt) > Date.now());
  assert.equal((await post('menu-session', { email, challenge: menuToken, code })).status, 400);
  assert.equal((await post('menu-image', { menuToken: challenge, name: 'Pudim' })).status, 401);
  assert.equal((await post('menu-preview', { menuToken: challenge, photoMode: 'menu', imageDataUrl: 'x' })).status, 401);
  assert.equal((await post('menu/upload-photo', { menuToken: challenge, image: 'x' })).status, 401);
  const requests = prisma.restaurantSignupRequest;
  const originalFind = requests.findFirst;
  Reflect.set(requests, 'findFirst', async () => null);
  t.after(() => { Reflect.set(requests, 'findFirst', originalFind); });
  const savePhoto = t.mock.method(trialMenuStore, 'saveUpload', async (ownerKey: string, image: string) => {
    assert.equal(ownerKey, menuOwnerKey(email));
    return { imageId: id, image };
  });
  for (const image of ['https://example.test/photo.png', 'data:image/jpeg;base64,ZmFrZQ==']) {
    assert.equal((await post('menu/upload-photo', { menuToken, image })).status, 422);
  }
  assert.equal(savePhoto.mock.callCount(), 0);
  const original = await sharp({ create: { width: 16, height: 20, channels: 3, background: '#964' } }).png().toBuffer();
  const upload = await post('menu/upload-photo', { menuToken, image: 'data:image/png;base64,' + original.toString('base64') });
  assert.equal(upload.status, 200);
  const photo = await upload.json();
  assert.equal(photo.imageId, id);
  assert.match(photo.image, /^data:image\/webp;base64,/u);
  assert.equal(savePhoto.mock.callCount(), 1);
  const basePayload = { email, menuToken, ownerName: 'Maria Lima', restaurantName: 'Doceria da Maria', category: 'DOCERIA',
    password: 'DoceAbobora6!', whatsapp: '11999999999', plan: 'BASICO', quotedMonthlyFee: 79.9 };
  const item = { name: 'Pudim', description: '', category: 'Doces', price: 7.9 };
  assert.equal((await post('activate', { ...basePayload, menuItems: [{ ...item, image: 'https://example.test/externa.jpg' }] })).status, 400);
  assert.equal((await post('activate', { ...basePayload, menuItems: [{ ...item, price: 0.001 }] })).status, 400);
  assert.equal((await post('activate', { ...basePayload, email: 'outro@example.test' })).status, 401);
  exists = true;
  const taken = await post('menu-session', { email, challenge, code });
  assert.equal(taken.status, 409);
  assert.equal((await taken.json()).code, 'TRIAL_EMAIL_IN_USE');
  assert.equal((await post('menu-session', { email, challenge, code: String((Number(code) + 1) % 1_000_000).padStart(6, '0') })).status, 400);
  assert.equal((await post('menu-preview', { menuToken, imageDataUrl: 'x' })).status, 409);
  assert.equal((await post('menu/upload-photo', { menuToken, image: 'x' })).status, 409);
  const unrelated = issueMenuSession('outra@example.test', '10000000-0000-4000-8000-000000000001');
  assert.equal((await post('activate', { ...basePayload, menuToken: unrelated.menuToken, menuItems: [item] })).status, 401);
  assert.equal(provider.mock.callCount(), 0);
});
