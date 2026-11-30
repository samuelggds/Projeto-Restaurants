// @ts-nocheck
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { afterEach, beforeEach } from 'node:test';
import jwt from 'jsonwebtoken';
import prisma from '../../../config/prisma.js';
import service, { ADMIN_PORTAL_GRANT_TTL_SECONDS } from './AdminPortalAccessService.js';

const originalRestaurantFindUnique = prisma.restaurant.findUnique;
const originalAuditFindFirst = prisma.auditLog.findFirst;
const originalJwtSecret = process.env.JWT_SECRET;

beforeEach(() => {
  process.env.JWT_SECRET = 'admin-portal-unit-test-secret-only';
});

afterEach(() => {
  prisma.restaurant.findUnique = originalRestaurantFindUnique;
  prisma.auditLog.findFirst = originalAuditFindFirst;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

test('emite grant administrativo do tenant por exatamente uma semana', async () => {
  const key = 'a'.repeat(43);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');

  prisma.restaurant.findUnique = async ({ where }) => {
    assert.equal(where.slug, 'north-pizza');
    return {
      id: 7,
      slug: 'north-pizza',
      active: true,
      accessBlockReason: 'NONE',
    };
  };

  prisma.auditLog.findFirst = async ({ where }) => {
    assert.equal(where.restaurantId, 7);
    return {
      id: 91,
      action: 'ADMIN_PORTAL_KEY_ROTATED',
      metadata: { keyHash },
      createdAt: new Date(),
    };
  };

  const result = await service.exchange('north-pizza', key);
  const decoded = jwt.decode(result.grant);

  assert.equal(result.restaurantId, 7);
  assert.equal(result.slug, 'north-pizza');
  assert.equal(result.expiresInSeconds, 7 * 24 * 60 * 60);
  assert.equal(result.expiresInSeconds, ADMIN_PORTAL_GRANT_TTL_SECONDS);
  assert.equal(decoded?.type, 'admin_portal_grant');
  assert.equal(decoded?.restaurantId, 7);
  assert.equal(decoded?.slug, 'north-pizza');
  assert.equal(Number(decoded?.exp) - Number(decoded?.iat), ADMIN_PORTAL_GRANT_TTL_SECONDS);
});


test('verify devolve a expiração validada do grant do mesmo tenant', async () => {
  const key = 'b'.repeat(43);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');

  prisma.restaurant.findUnique = async ({ where }) => ({
    id: where.slug ? 8 : where.id,
    slug: 'sushi-house',
    active: true,
    accessBlockReason: 'NONE',
  });
  prisma.auditLog.findFirst = async () => ({
    id: 101,
    action: 'ADMIN_PORTAL_KEY_ROTATED',
    metadata: { keyHash },
    createdAt: new Date(),
  });

  const exchanged = await service.exchange('sushi-house', key);
  const decoded = jwt.decode(exchanged.grant);
  const verified = await service.verifyGrant('sushi-house', exchanged.grant);

  assert.equal(verified.restaurantId, 8);
  assert.equal(verified.slug, 'sushi-house');
  assert.equal(verified.expiresAt, new Date(Number(decoded?.exp) * 1000).toISOString());
});


test('o link válido de restaurante bloqueado somente por cobrança ainda permite login e regularização', async () => {
  const key = 'c'.repeat(43);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  prisma.restaurant.findUnique = async ({ where }) => ({
    id: where.id || 7,
    slug: 'north-pizza',
    active: false,
    accessBlockReason: 'BILLING',
  });
  prisma.auditLog.findFirst = async () => ({
    id: 112, action: 'ADMIN_PORTAL_KEY_ROTATED', metadata: { keyHash },
  });
  const exchanged = await service.exchange('north-pizza', key);
  const verified = await service.verifyGrant('north-pizza', exchanged.grant);
  assert.equal(exchanged.restaurantId, 7);
  assert.equal(verified.valid, true);
  assert.equal(verified.restaurantId, 7);
});

test('o link privado não contorna suspensão manual, inatividade sem motivo ou chave revogada', async () => {
  const key = 'd'.repeat(43);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  let state = { active: false, accessBlockReason: 'MANUAL' };
  let revoked = false;
  prisma.restaurant.findUnique = async ({ where }) => ({
    id: where.id || 7, slug: 'north-pizza', ...state,
  });
  prisma.auditLog.findFirst = async () => ({
    id: 115, action: revoked ? 'ADMIN_PORTAL_KEY_REVOKED' : 'ADMIN_PORTAL_KEY_ROTATED',
    metadata: { keyHash },
  });
  await assert.rejects(() => service.exchange('north-pizza', key), { statusCode: 404 });
  state = { active: false, accessBlockReason: 'NONE' };
  await assert.rejects(() => service.exchange('north-pizza', key), { statusCode: 404 });
  state = { active: false, accessBlockReason: 'BILLING' };
  const result = await service.exchange('north-pizza', key);
  revoked = true;
  await assert.rejects(() => service.verifyGrant('north-pizza', result.grant), { statusCode: 404 });
});


test('branding do ADMIN com BILLING retorna somente identidade após grant válido', async () => {
  const key = 'f'.repeat(43);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  prisma.restaurant.findUnique = async ({ where, select }) => {
    if (where.slug) return { id: 7, slug: 'north-pizza', active: false, accessBlockReason: 'BILLING' };
    if (select.settings) return {
      id: 7, slug: 'north-pizza', name: 'North Pizza',
      description: 'Pizza artesanal',
      logo: '/marketing-vitrines/cardapios/pizza.webp',
      coverImage: 'data:image/webp;base64,YWJj',
      settings: { primaryColor: '#ab482a' },
    };
    return { id: 7, slug: 'north-pizza', active: false, accessBlockReason: 'BILLING' };
  };
  prisma.auditLog.findFirst = async () => ({
    id: 130, action: 'ADMIN_PORTAL_KEY_ROTATED', metadata: { keyHash },
  });
  const issued = await service.exchange('north-pizza', key);
  const result = await service.getBranding('north-pizza', issued.grant);
  assert.deepEqual(result, {
    restaurant: {
      name: 'North Pizza', description: 'Pizza artesanal',
      logo: '/marketing-vitrines/cardapios/pizza.webp',
      coverImage: 'data:image/webp;base64,YWJj',
    },
    primaryColor: '#ab482a',
  });
  assert.equal('active' in result, false);
  assert.equal('invoice' in result, false);
  assert.equal('restaurantId' in result, false);
  await assert.rejects(() => service.getBranding('outro-restaurante', issued.grant), { statusCode: 404 });
});
