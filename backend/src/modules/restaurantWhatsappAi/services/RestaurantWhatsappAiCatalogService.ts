import { whatsappAiMayRespond } from '../domain/restaurantWhatsappAiPreferences.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { OrderType } from '@prisma/client';
import prisma from '../../../config/prisma.js';
import { withTenantDbContext, type TenantDbClient } from '../../../database/tenantDbContext.js';
import restaurantAccessService from '../../billing/services/RestaurantAccessService.js';
import orderPricingService from '../../orders/services/OrderPricingService.js';
import { isRestaurantOpenForOrders } from '../../orders/utils/restaurantAvailability.js';
import { resolveProductBasePricing } from '../../products/utils/productDiscount.js';
import {
  isRestaurantWhatsappAiPilotEnabled,
  MAX_CATALOG_ITEMS,
  parseRestaurantWhatsappAiSelection,
  safeRestaurantWhatsappMenuName,
} from '../domain/restaurantWhatsappAiPolicy.js';

export type ConnectionInput = { instanceName: string; webhookToken: string };
type Connection = { restaurantId: number; webhookSecretHash: string; status: string };
type CatalogEntry = { ref: number; name: string; priceCents: number };
type InternalEntry = CatalogEntry & { productId: number; configurationVersion: number };

const instancePattern = /^gastronexa-(?:(?:dev|test|stage|prod)-[1-9][0-9]*-[a-f0-9]{16}|[1-9][0-9]*)$/u;

// Resolve identity only from the authenticated provider binding. No restaurantId,
// customer identity, price or payment information from the webhook/model is accepted.
export async function authorizeRestaurantWhatsappAiConnection(input: ConnectionInput): Promise<number | null> {
  if (typeof input.instanceName !== 'string' || input.instanceName.length > 191 ||
      !instancePattern.test(input.instanceName) ||
      typeof input.webhookToken !== 'string' || !/^[a-f0-9]{64}$/u.test(input.webhookToken)) return null;
  const [row] = await prisma.$queryRaw<Connection[]>`
    SELECT "restaurantId", "webhookSecretHash", "status"
    FROM "RestaurantWhatsappConnection"
    WHERE "externalInstanceId" = ${input.instanceName} AND "provider" = 'EVOLUTION'
    LIMIT 1
  `;
  if (!row || row.status !== 'CONNECTED' || !/^[a-f0-9]{64}$/u.test(row.webhookSecretHash)) return null;
  const actual = createHash('sha256').update(input.webhookToken).digest();
  if (!timingSafeEqual(actual, Buffer.from(row.webhookSecretHash, 'hex'))) return null;
  if (!isRestaurantWhatsappAiPilotEnabled(row.restaurantId)) return null;
  const access = await restaurantAccessService.evaluate(row.restaurantId);
  if (access?.allowed !== true) return null;
  const preferences = await withTenantDbContext(row.restaurantId, db => db.restaurantSettings.findUnique({
    where: { restaurantId: row.restaurantId },
    select: { whatsappEnabled: true, whatsappAiEnabled: true, whatsappAiBusinessHoursOnly: true, isOpenForOrders: true, businessHours: true, timezone: true },
  }));
  return preferences?.whatsappEnabled && whatsappAiMayRespond(preferences) ? row.restaurantId : null;
}

export async function loadRestaurantWhatsappAiSimpleCatalog(db: TenantDbClient, restaurantId: number) {
  const settings = await db.restaurantSettings.findUnique({
    where: { restaurantId },
    select: {
      whatsappEnabled: true,
      acceptsPickup: true,
      isOpenForOrders: true,
      businessHours: true,
      timezone: true,
      restaurant: { select: { active: true } },
    },
  });
  if (!settings?.restaurant.active || !settings.whatsappEnabled || !settings.acceptsPickup ||
      !isRestaurantOpenForOrders(settings.isOpenForOrders, settings.businessHours, new Date(), settings.timezone)) return null;
  // First pilot intentionally supports simple products only. Do not silently
  // discard required options, combos, portions or customer customization.
  const products = await db.product.findMany({
    where: {
      restaurantId,
      active: true,
      kind: 'STANDARD',
      saleMode: 'COMPLETE',
      pricingMode: 'BASE',
      OR: [{ stock: null }, { stock: { gt: 0 } }],
      ingredients: { none: {} },
      optionGroups: { none: {} },
      compositionItems: { none: {} },
      comboGroups: { none: {} },
      portionConfiguration: { is: null },
    },
    select: {
      id: true, restaurantId: true, name: true, price: true,
      configurationVersion: true,
      discount: { select: { restaurantId: true, kind: true, value: true, active: true, startsAt: true, endsAt: true } },
    },
    orderBy: { id: 'asc' },
    take: MAX_CATALOG_ITEMS,
  });
  const entries: InternalEntry[] = [];
  for (const product of products) {
    if (product.restaurantId !== restaurantId ||
        (product.discount && product.discount.restaurantId !== restaurantId)) continue;
    const name = safeRestaurantWhatsappMenuName(product.name);
    if (!name) continue;
    const pricing = resolveProductBasePricing(product);
    const priceCents = Math.round(pricing.effectiveBasePrice * 100);
    if (!Number.isSafeInteger(priceCents) || priceCents < 0) continue;
    entries.push({ ref: entries.length + 1, name, priceCents, productId: product.id, configurationVersion: product.configurationVersion });
  }
  return entries;
}

async function loadCatalog(restaurantId: number) {
  return withTenantDbContext(restaurantId, db => loadRestaurantWhatsappAiSimpleCatalog(db, restaurantId));
}

export function simpleCatalogSnapshot(entries: readonly InternalEntry[]) {
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

/**
 * Internal, read-only foundation. Not connected to an HTTP route, worker or
 * OpenAI. Never serialize the returned function or pass the connection input
 * to the model. Only the explicit catalog DTO may be used as model context.
 * Each quote is bound to this exact catalog snapshot and provider connection.
 */
export async function prepareRestaurantWhatsappAiCatalog(input: ConnectionInput, expectedRestaurantId?: number) {
  // Copy primitive credentials so later mutation of the caller object cannot
  // change the restaurant binding of the returned closure.
  const binding = { instanceName: input.instanceName, webhookToken: input.webhookToken };
  const restaurantId = await authorizeRestaurantWhatsappAiConnection(binding);
  if (restaurantId === null || (expectedRestaurantId !== undefined && restaurantId !== expectedRestaurantId)) return null;
  const entries = await loadCatalog(restaurantId);
  if (!entries?.length) return null;
  const catalog: CatalogEntry[] = entries.map(({ ref, name, priceCents }) => ({ ref, name, priceCents }));
  const byRef = new Map(entries.map((entry) => [entry.ref, entry]));
  const allowedRefs = new Set(byRef.keys());

  return {
    catalog,
    snapshot: simpleCatalogSnapshot(entries),
    resolveSimpleSelection(raw: unknown) {
      const selection = parseRestaurantWhatsappAiSelection(raw, allowedRefs);
      if (!selection) return null;
      return selection.map(item => ({...byRef.get(item.ref)!, quantity:item.quantity}));
    },
    async quotePickup(raw: unknown) {
      const selection = parseRestaurantWhatsappAiSelection(raw, allowedRefs);
      if (!selection) return null;
      try {
        if (await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return null;
        const fresh = await loadCatalog(restaurantId);
        if (!fresh) return null;
        const current = new Map(fresh.map((entry) => [entry.productId, entry]));
        const items = [];
        for (const item of selection) {
          const original = byRef.get(item.ref)!;
          const latest = current.get(original.productId);
          if (!latest || latest.configurationVersion !== original.configurationVersion ||
              latest.priceCents !== original.priceCents || latest.name !== original.name) return null;
          items.push({ productId: original.productId, quantity: item.quantity, configurationVersion: original.configurationVersion });
        }
        const quote = await withTenantDbContext(restaurantId, (db) =>
          orderPricingService.quote({ restaurantId, type: OrderType.RETIRADA, items, db }),
        );
        const totalCents = Math.round(quote.total * 100);
        if (!Number.isSafeInteger(totalCents) || totalCents < 0) return null;
        // No raw quote, customer data, exact stock, error or internal identifier.
        return { totalCents, currency: 'BRL' as const };
      } catch {
        return null;
      }
    },
  };
}
