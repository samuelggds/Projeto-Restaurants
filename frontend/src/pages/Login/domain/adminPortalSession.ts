import api from '../../../Services/api';
import { readStorage, removeStorage, writeStorage } from '../../../shared/storage/safeStorage';

const sessionKey = (slug: string) => `gastronexa:admin-portal:${slug}`;

export type AdminPortalGrantContext = {
  valid: boolean;
  restaurantId: number;
  slug: string;
  expiresAt: string | null;
};

let pendingExchange:
  | { slug: string; key: string; request: Promise<string> }
  | null = null;
let pendingVerify:
  | { slug: string; grant: string; request: Promise<AdminPortalGrantContext> }
  | null = null;

function storeAdminPortalGrant(slug: string, grant: string, persistent: boolean) {
  const key = sessionKey(slug);
  if (persistent && writeStorage(key, grant)) {
    removeStorage(key, 'sessionStorage');
  } else {
    writeStorage(key, grant, 'sessionStorage');
  }
}

export function getAdminPortalGrant(slug: string) {
  return readStorage(sessionKey(slug), 'sessionStorage') || readStorage(sessionKey(slug)) || '';
}

function clearAdminPortalGrant(slug: string, grant: string) {
  const key = sessionKey(slug);
  for (const area of ['sessionStorage', 'localStorage'] as const) {
    if (readStorage(key, area) === grant) removeStorage(key, area);
  }
}

export function exchangeAdminPortalKey(slug: string, key: string) {
  if (pendingExchange?.slug === slug && pendingExchange.key === key) {
    return pendingExchange.request;
  }

  const request = api
    .post(`/admin-portal/${encodeURIComponent(slug)}/exchange`, { key, grantVersion: 2 })
    .then((response) => {
      const grant = String(response.data?.grant || '');
      if (!grant) throw new Error('Página não encontrada.');
      storeAdminPortalGrant(slug, grant, response.data?.expiresInSeconds === null);
      return grant;
    })
    .finally(() => {
      if (pendingExchange?.request === request) pendingExchange = null;
    });

  pendingExchange = { slug, key, request };
  return request;
}

export function verifyAdminPortalGrant(slug: string): Promise<AdminPortalGrantContext> {
  const grant = getAdminPortalGrant(slug);
  if (!grant) return Promise.reject(new Error('Página não encontrada.'));

  if (pendingVerify?.slug === slug && pendingVerify.grant === grant) {
    return pendingVerify.request;
  }

  const request = api
    .post(`/admin-portal/${encodeURIComponent(slug)}/verify`, { grant })
    .then((response) => {
      const { valid, restaurantId, slug: verifiedSlug, expiresAt } = response.data || {};
      if (
        valid !== true || verifiedSlug !== slug || !Number.isSafeInteger(restaurantId) || restaurantId <= 0 ||
        (expiresAt !== null && (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))))
      ) {
        clearAdminPortalGrant(slug, grant);
        throw new Error('Página não encontrada.');
      }
      return {
        valid: true,
        restaurantId,
        slug,
        expiresAt,
      };
    })
    .catch((error) => {
      if ([401, 403, 404].includes(error?.response?.status)) clearAdminPortalGrant(slug, grant);
      throw error;
    })
    .finally(() => {
      if (pendingVerify?.request === request) pendingVerify = null;
    });

  pendingVerify = { slug, grant, request };
  return request;
}
