import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { type AddressInfo } from 'node:net';
import express from 'express';
import nodemailer from 'nodemailer';
import prisma from '../../../config/prisma.js';
import adminPortalService from '../../adminPortal/services/AdminPortalAccessService.js';
import createRestaurantService, { TrialPlanChangedError } from '../services/CreateRestaurantService.js';
import router from './PublicRestaurantTrialRoutes.js';

test('cadastro aberto exige o código do titular, aceita apenas dados previstos e limita o envio de e-mail', async (t) => {
  const env = {
    JWT_SECRET: 'restaurant-trial-integration-test',
    SMTP_HOST: 'smtp.invalid', SMTP_USER: 'trial@example.test', SMTP_PASS: 'only-for-tests',
    SMTP_AUTH_TYPE: 'basic',
  };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }

  let code = '';
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (mail: { to: string; text: string }) => {
      assert.equal(mail.to, 'dono@example.test');
      code = mail.text.match(/\b\d{6}\b/u)?.[0] || '';
    },
  }));
  const app = express();
  app.use(express.json());
  app.use('/restaurant-trials', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/restaurant-trials`;
  const post = (path: string, body: Record<string, unknown>) => fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const email = 'Dono@example.test';
  assert.deepEqual(await (await fetch(base + '/availability')).json(), { available: true, manualApproval: true });
  const issued = await post('/challenge', { email });
  const { challenge, expiresInMinutes } = await issued.json();
  assert.equal(issued.status, 200);
  assert.equal(issued.headers.get('cache-control'), 'no-store');
  assert.equal(expiresInMinutes, 15);
  assert.match(code, /^\d{6}$/u);

  const data = { email, code, challenge, plan: 'BASICO', category: 'PADARIA', quotedMonthlyFee: 79.9,
    ownerName: 'Dona da padaria', restaurantName: 'Pão Mineiro', password: 'UmaNuvem1!', whatsapp: '+55 (11) 99999-9999' };
  assert.equal((await post('/activate', { ...data, email: 'outro@example.test' })).status, 400);
  const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  assert.equal((await post('/activate', { ...data, code: wrongCode })).status, 400);
  assert.equal((await post('/activate', { ...data, plan: 'GESTAO_TOTAL' })).status, 400);
  assert.equal((await post('/activate', { ...data, role: 'SUPER_ADMIN' })).status, 400);
  assert.equal((await post('/requests', { ...data, paidAt: new Date().toISOString() })).status, 400);
  await post('/challenge', { email });
  await post('/challenge', { email });
  assert.equal((await post('/challenge', { email })).status, 429);
});
