import type { TenantDbClient } from '../../../database/tenantDbContext.js';
import { withTenantDbContext } from '../../../database/tenantDbContext.js';
import {
  estimateRestaurantWhatsappTextMicros,
  MAX_MODEL_INPUT_TOKENS,
  MAX_MODEL_COMPLETION_TOKENS,
  RESTAURANT_WHATSAPP_AI_MODEL,
} from '../domain/restaurantWhatsappAiPolicy.js';
import { restaurantWhatsappAiBudgetLimits } from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { AUDIO_HOLD_MICROS, RESTAURANT_WHATSAPP_AUDIO_MODEL, audioUsageCostMicros } from '../domain/restaurantWhatsappAiAudioPolicy.js';

type BudgetRow = { limitMicros: bigint; encumberedMicros: bigint };
type ReservationRow = {
  period: string; status: 'HELD' | 'UNCERTAIN' | 'SETTLED';
  reservedMicros: bigint; chargedMicros: bigint | null; model: string;
};
type RequestIdentity = { restaurantId: number; eventKey: string };
type Usage = { inputTokens: number; outputTokens: number };

const maxTextMicros = BigInt(estimateRestaurantWhatsappTextMicros(
  MAX_MODEL_INPUT_TOKENS, MAX_MODEL_COMPLETION_TOKENS,
)!);

async function lockBudget(db: TenantDbClient) {
  // One short transaction lock across replicas, tenants and months.
  // Never call an external provider while holding it.
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('restaurant-whatsapp-ai-budget-v1', 0))::text`;
}

/** Internal only: call while holding the authenticated conversation row lock.
 * The model never supplies the tenant, reservation amount or authorization.
 */
export function reserveRestaurantWhatsappAiText(db: TenantDbClient, identity: RequestIdentity) {
  return reserveBudget(db, identity, RESTAURANT_WHATSAPP_AI_MODEL, maxTextMicros);
}

export function reserveRestaurantWhatsappAiAudio(db: TenantDbClient, identity: RequestIdentity) {
  return reserveBudget(db, identity, RESTAURANT_WHATSAPP_AUDIO_MODEL, AUDIO_HOLD_MICROS);
}

async function reserveBudget(db: TenantDbClient, identity: RequestIdentity, model: string, amount: bigint) {
  const limits = restaurantWhatsappAiBudgetLimits();
  if (!limits) return false;
  const { restaurantId, eventKey } = identity;
  await lockBudget(db);
  const [existing] = await db.$queryRaw<Array<{ status: string }>>`
    SELECT "status" FROM "RestaurantWhatsappAiReservation"
    WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
  `;
  if (existing) return false;
  const [paused] = await db.$queryRaw<Array<{ blocked: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "RestaurantWhatsappAiPlatformBudget" WHERE "blocked") AS "blocked"
  `;
  if (paused?.blocked !== false) return false;
  const [month] = await db.$queryRaw<Array<{ period: string }>>`
    SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM') AS "period"
  `;
  if (!month) return false;
  const { period } = month;
  // Stored caps may decrease but never increase through a stale replica.
  await db.$executeRaw`
    INSERT INTO "RestaurantWhatsappAiPlatformBudget" ("period", "limitMicros")
    VALUES (${period}, ${limits.platform})
    ON CONFLICT ("period") DO UPDATE SET "limitMicros" =
      LEAST("RestaurantWhatsappAiPlatformBudget"."limitMicros", EXCLUDED."limitMicros")
  `;
  await db.$executeRaw`
    INSERT INTO "RestaurantWhatsappAiTenantBudget" ("restaurantId", "period", "limitMicros")
    VALUES (${restaurantId}, ${period}, ${limits.tenant})
    ON CONFLICT ("restaurantId", "period") DO UPDATE SET "limitMicros" =
      LEAST("RestaurantWhatsappAiTenantBudget"."limitMicros", EXCLUDED."limitMicros")
  `;
  const [platform] = await db.$queryRaw<BudgetRow[]>`
    SELECT "limitMicros", "encumberedMicros" FROM "RestaurantWhatsappAiPlatformBudget"
    WHERE "period" = ${period} FOR UPDATE
  `;
  const [tenant] = await db.$queryRaw<BudgetRow[]>`
    SELECT "limitMicros", "encumberedMicros" FROM "RestaurantWhatsappAiTenantBudget"
    WHERE "restaurantId" = ${restaurantId} AND "period" = ${period} FOR UPDATE
  `;
  if (!platform || !tenant ||
      platform.encumberedMicros + amount > platform.limitMicros ||
      tenant.encumberedMicros + amount > tenant.limitMicros) return false;
  await db.$executeRaw`
    INSERT INTO "RestaurantWhatsappAiReservation"
      ("restaurantId", "eventKey", "period", "model", "reservedMicros")
    VALUES (${restaurantId}, ${eventKey}, ${period}, ${model}, ${amount})
  `;
  await db.$executeRaw`
    UPDATE "RestaurantWhatsappAiPlatformBudget" SET "encumberedMicros" = "encumberedMicros" + ${amount}
    WHERE "period" = ${period}
  `;
  await db.$executeRaw`
    UPDATE "RestaurantWhatsappAiTenantBudget" SET "encumberedMicros" = "encumberedMicros" + ${amount}
    WHERE "restaurantId" = ${restaurantId} AND "period" = ${period}
  `;
  return true;
}

/** Internal provider-result path. Verified usage settles once; unknown,
 * invalid or over-limit usage retains the hold and pauses inference globally.
 * Accounting remains possible after feature or tenant disablement.
 */
export async function settleRestaurantWhatsappAiText(identity: RequestIdentity, usage: Usage | null) {
  const cost = usage === null ? null :
    estimateRestaurantWhatsappTextMicros(usage.inputTokens, usage.outputTokens);
  const charge = cost !== null && cost > 0 ? BigInt(cost) : null;
  return settleBudget(identity, RESTAURANT_WHATSAPP_AI_MODEL, charge);
}

export function settleRestaurantWhatsappAiAudio(identity: RequestIdentity, seconds: number | null) {
  return settleBudget(identity, RESTAURANT_WHATSAPP_AUDIO_MODEL, audioUsageCostMicros(seconds));
}

async function settleBudget(identity: RequestIdentity, model: string, charge: bigint | null) {
  const { restaurantId, eventKey } = identity;
  return withTenantDbContext(restaurantId, async (db) => {
    await lockBudget(db);
    const [reservation] = await db.$queryRaw<ReservationRow[]>`
      SELECT "period", "status", "reservedMicros", "chargedMicros", "model"
      FROM "RestaurantWhatsappAiReservation"
      WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey} FOR UPDATE
    `;
    if (!reservation || reservation.model !== model) return false;
    if (reservation.status === 'SETTLED') return charge !== null && charge === reservation.chargedMicros;
    if (reservation.status === 'UNCERTAIN') return false;
    if (charge === null || charge > reservation.reservedMicros) {
      await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiReservation" SET "status" = 'UNCERTAIN', "updatedAt" = CURRENT_TIMESTAMP
        WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
      `;
      await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiPlatformBudget" SET "blocked" = true
        WHERE "period" = ${reservation.period}
      `;
      return false;
    }
    const release = reservation.reservedMicros - charge;
    const globalUpdated = await db.$executeRaw`
      UPDATE "RestaurantWhatsappAiPlatformBudget" SET "encumberedMicros" = "encumberedMicros" - ${release}
      WHERE "period" = ${reservation.period} AND "encumberedMicros" >= ${reservation.reservedMicros}
    `;
    const tenantUpdated = await db.$executeRaw`
      UPDATE "RestaurantWhatsappAiTenantBudget" SET "encumberedMicros" = "encumberedMicros" - ${release}
      WHERE "restaurantId" = ${restaurantId} AND "period" = ${reservation.period}
        AND "encumberedMicros" >= ${reservation.reservedMicros}
    `;
    if (globalUpdated !== 1 || tenantUpdated !== 1) throw new Error('Inconsistent WhatsApp AI budget accounting.');
    await db.$executeRaw`
      UPDATE "RestaurantWhatsappAiReservation" SET "status" = 'SETTLED', "chargedMicros" = ${charge},
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
    `;
    return true;
  });
}

/** Used only while recovering the expired, locked conversation. No credit is
 * refunded and no provider request is retried; global pause survives months.
 */
export async function abandonRestaurantWhatsappAiText(db: TenantDbClient, identity: RequestIdentity) {
  await lockBudget(db);
  const { restaurantId, eventKey } = identity;
  const [row] = await db.$queryRaw<ReservationRow[]>`
    SELECT "period", "status", "reservedMicros", "chargedMicros", "model"
    FROM "RestaurantWhatsappAiReservation"
    WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey} FOR UPDATE
  `;
  if (!row || row.status === 'SETTLED') return;
  await db.$executeRaw`
    UPDATE "RestaurantWhatsappAiReservation" SET "status" = 'UNCERTAIN', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey} AND "status" = 'HELD'
  `;
  const blocked = await db.$executeRaw`
    UPDATE "RestaurantWhatsappAiPlatformBudget" SET "blocked" = true WHERE "period" = ${row.period}
  `;
  if (blocked !== 1) throw new Error('Inconsistent expired WhatsApp AI reservation.');
}
