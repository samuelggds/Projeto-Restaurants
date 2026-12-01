import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Prisma } from '@prisma/client';
import prisma from '../../../config/prisma.js';
import { getJwtSecret } from '../../../config/auth.js';
import { isBundledRestaurantPhoto } from '../../restaurantSettings/utils/normalizeRestaurantImage.js';

const ROTATED_ACTION = 'ADMIN_PORTAL_KEY_ROTATED';
const REVOKED_ACTION = 'ADMIN_PORTAL_KEY_REVOKED';
const LEGACY_GRANT_TTL_SECONDS = 7 * 24 * 60 * 60;
const PORTAL_GRANT_AUDIENCE = 'gastronexa:admin-portal-login';
const PORTAL_KEY_ID = 'portal-v2';

function portalSigningKey() {
  return crypto.createHmac('sha256', getJwtSecret()).update(PORTAL_GRANT_AUDIENCE).digest();
}

export class AdminPortalAccessError extends Error {
  constructor(
    message: string,
    readonly statusCode = 404,
    readonly code = 'ADMIN_PORTAL_NOT_FOUND',
  ) {
    super(message);
    this.name = 'AdminPortalAccessError';
  }
}

type AuditContext = {
  actorUserId: number;
  ipAddress?: string | null;
  requestId?: string | null;
  userAgent?: string | null;
};

type AdminPortalMetadata = {
  keyHash?: string;
};

function permitsAdministrativePortalAccess(restaurant: {
  active: boolean;
  accessBlockReason: string | null;
} | null): boolean {
  if (!restaurant) return false;
  const reason = String(restaurant.accessBlockReason || 'NONE').toUpperCase();
  // Billing suspension must not make the payment recovery/login unreachable.
  // Manual suspension (including an inactive tenant with no billing reason)
  // never grants administrative portal access.
  return reason !== 'MANUAL' && (restaurant.active || reason === 'BILLING');
}

type AdminPortalGrantPayload = jwt.JwtPayload & {
  type?: string;
  restaurantId?: number;
  slug?: string;
  rotationAuditLogId?: number;
  keyHash?: string;
};

function normalizeSlug(value: unknown) {
  const slug = String(value || '').trim().toLowerCase();
  return /^[a-z0-9_-]{1,100}$/u.test(slug) ? slug : '';
}

function normalizeKey(value: unknown) {
  const key = String(value || '').trim();
  return /^[A-Za-z0-9_-]{32,128}$/u.test(key) ? key : '';
}

function hashKey(key: string) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function safeEqual(left: string, right: string) {
  if (!/^[a-f0-9]{64}$/u.test(left) || !/^[a-f0-9]{64}$/u.test(right)) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

async function latestPortalEvent(restaurantId: number) {
  return prisma.auditLog.findFirst({
    where: {
      restaurantId,
      action: { in: [ROTATED_ACTION, REVOKED_ACTION] },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

async function assertCurrentRotation(restaurantId: number, rotationAuditLogId: number) {
  const latest = await latestPortalEvent(restaurantId);
  if (!latest || latest.action !== ROTATED_ACTION || latest.id !== rotationAuditLogId) {
    throw new AdminPortalAccessError('Acesso administrativo indisponível.');
  }
  return latest;
}

export class AdminPortalAccessService {
  async matchesCurrentKey(restaurantId: number, key: string) {
    const entry = await latestPortalEvent(restaurantId);
    if (entry?.action !== ROTATED_ACTION) return false;
    const metadata = (entry.metadata || {}) as AdminPortalMetadata;
    return safeEqual(String(metadata.keyHash || ''), hashKey(key));
  }

  async recordKey(
    db: Prisma.TransactionClient,
    restaurant: { id: number; name: string },
    key: string,
    role: 'ADMIN' | 'SUPER_ADMIN',
    context: AuditContext,
  ) {
    return db.auditLog.create({
      data: {
        userId: context.actorUserId,
        userRole: role,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        action: ROTATED_ACTION,
        resource: `Restaurant:${restaurant.id}:admin-portal`,
        ipAddress: context.ipAddress || null,
        requestId: context.requestId || null,
        userAgent: context.userAgent || null,
        metadata: { keyHash: hashKey(key) },
      },
      select: { id: true },
    });
  }

  async rotate(restaurantId: number, context: AuditContext) {
    if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
      throw new AdminPortalAccessError('Restaurante inválido.', 400, 'INVALID_RESTAURANT');
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, name: true, slug: true },
    });
    if (!restaurant) {
      throw new AdminPortalAccessError('Restaurante não encontrado.');
    }

    const key = crypto.randomBytes(32).toString('base64url');
    const audit = await this.recordKey(prisma, restaurant, key, 'SUPER_ADMIN', context);

    return {
      restaurantId: restaurant.id,
      slug: restaurant.slug,
      key,
      expiresAt: null,
      rotationId: audit.id,
    };
  }

  async revoke(restaurantId: number, context: AuditContext) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, name: true },
    });
    if (!restaurant) throw new AdminPortalAccessError('Restaurante não encontrado.');

    await prisma.auditLog.create({
      data: {
        userId: context.actorUserId,
        userRole: 'SUPER_ADMIN',
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        action: REVOKED_ACTION,
        resource: `Restaurant:${restaurant.id}:admin-portal`,
        ipAddress: context.ipAddress || null,
        requestId: context.requestId || null,
        userAgent: context.userAgent || null,
        metadata: { revokedAt: new Date().toISOString() },
      },
    });

    return { revoked: true };
  }

  async exchange(slugInput: unknown, keyInput: unknown, persistent = true) {
    const slug = normalizeSlug(slugInput);
    const key = normalizeKey(keyInput);
    if (!slug || !key) throw new AdminPortalAccessError('Página não encontrada.');

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug },
      select: { id: true, slug: true, active: true, accessBlockReason: true },
    });
    if (!permitsAdministrativePortalAccess(restaurant)) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    const latest = await latestPortalEvent(restaurant.id);
    if (!latest || latest.action !== ROTATED_ACTION) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    const metadata = (latest.metadata || {}) as AdminPortalMetadata;
    const expectedHash = String(metadata.keyHash || '');
    if (!expectedHash || !safeEqual(expectedHash, hashKey(key))) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    const claims = {
      type: 'admin_portal_grant',
      restaurantId: restaurant.id,
      slug: restaurant.slug,
      rotationAuditLogId: latest.id,
    };
    const grant = persistent
      ? jwt.sign({ ...claims, keyHash: expectedHash }, portalSigningKey(), {
          audience: PORTAL_GRANT_AUDIENCE, keyid: PORTAL_KEY_ID, algorithm: 'HS256',
        })
      : jwt.sign(claims, getJwtSecret(), { expiresIn: LEGACY_GRANT_TTL_SECONDS, algorithm: 'HS256' });

    return {
      grant,
      restaurantId: restaurant.id,
      slug: restaurant.slug,
      expiresInSeconds: persistent ? null : LEGACY_GRANT_TTL_SECONDS,
    };
  }

  async getBranding(slugInput: unknown, grantInput: unknown) {
    const grant = await this.verifyGrant(slugInput, grantInput);
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: grant.restaurantId },
      select: {
        id: true, slug: true, name: true, logo: true, coverImage: true,
        description: true, settings: { select: { primaryColor: true } },
      },
    });
    if (!restaurant || restaurant.slug !== grant.slug) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }
    const image = (value: string | null) => {
      const raw = String(value || '').trim();
      return raw.length <= 700_000 &&
        (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/iu.test(raw) ||
          /^https:\/\//iu.test(raw) || isBundledRestaurantPhoto(raw))
        ? raw : '';
    };
    return {
      restaurant: {
        name: restaurant.name,
        description: restaurant.description || '',
        logo: image(restaurant.logo),
        coverImage: image(restaurant.coverImage),
      },
      primaryColor: restaurant.settings?.primaryColor || null,
    };
  }

  async verifyGrant(slugInput: unknown, grantInput: unknown) {
    const slug = normalizeSlug(slugInput);
    const grant = String(grantInput || '').trim();
    if (!slug || !grant) throw new AdminPortalAccessError('Página não encontrada.');

    let decoded: AdminPortalGrantPayload;
    let persistent: boolean;
    try {
      persistent = jwt.decode(grant, { complete: true })?.header.kid === PORTAL_KEY_ID;
      const verified = persistent
        ? jwt.verify(grant, portalSigningKey(), { algorithms: ['HS256'], audience: PORTAL_GRANT_AUDIENCE })
        : jwt.verify(grant, getJwtSecret(), { algorithms: ['HS256'] });
      if (!verified || typeof verified === 'string') throw new Error('invalid');
      decoded = verified as AdminPortalGrantPayload;
    } catch {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    const restaurantId = Number(decoded.restaurantId || 0);
    const rotationAuditLogId = Number(decoded.rotationAuditLogId || 0);
    if (
      decoded.type !== 'admin_portal_grant' ||
      decoded.slug !== slug ||
      !Number.isInteger(restaurantId) ||
      restaurantId <= 0 ||
      !Number.isInteger(rotationAuditLogId) ||
      rotationAuditLogId <= 0 ||
      (!persistent && (!Number.isSafeInteger(decoded.exp) || !(decoded.exp! > 0)))
    ) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    const rotation = await assertCurrentRotation(restaurantId, rotationAuditLogId);
    if (persistent && !safeEqual(decoded.keyHash || '', String((rotation.metadata as AdminPortalMetadata | null)?.keyHash || ''))) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, slug: true, active: true, accessBlockReason: true },
    });
    if (!permitsAdministrativePortalAccess(restaurant) || restaurant?.slug !== slug) {
      throw new AdminPortalAccessError('Página não encontrada.');
    }

    return {
      valid: true,
      restaurantId: restaurant.id,
      slug: restaurant.slug,
      expiresAt: decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null,
    };
  }
}

export default new AdminPortalAccessService();
