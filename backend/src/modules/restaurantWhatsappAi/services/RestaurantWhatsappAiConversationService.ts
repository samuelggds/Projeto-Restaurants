import { createHash } from 'node:crypto';
import { withTenantDbContext, type TenantDbClient } from '../../../database/tenantDbContext.js';
import { authorizeRestaurantWhatsappAiConnection, prepareRestaurantWhatsappAiCatalog, type ConnectionInput } from './RestaurantWhatsappAiCatalogService.js';
import {
  CONVERSATION_IDLE_MINUTES,
  deriveRestaurantWhatsappAiKeys,
  isConversationPhase,
  parseRestaurantWhatsappAiInbound,
  type ConversationPhase,
} from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { isRestaurantWhatsappAiPilotEnabled } from '../domain/restaurantWhatsappAiPolicy.js';
import { reserveRestaurantWhatsappAiText, settleRestaurantWhatsappAiText, abandonRestaurantWhatsappAiText } from './RestaurantWhatsappAiBudgetService.js';

type SessionRow = {
  phase: ConversationPhase; activeEventKey: string | null; lastMessageAt: bigint; expired: boolean;
};
type Identity = { restaurantId: number; conversationKey: string; eventKey: string };

async function connectionStillActive(db: TenantDbClient, restaurantId: number, input: ConnectionInput) {
  if (!isRestaurantWhatsappAiPilotEnabled(restaurantId)) return false;
  const hash = createHash('sha256').update(input.webhookToken).digest('hex');
  const rows = await db.$queryRaw<Array<{ id: number }>>`
    SELECT r."id" FROM "RestaurantWhatsappConnection" c
    JOIN "Restaurant" r ON r."id" = c."restaurantId"
    JOIN "RestaurantSettings" s ON s."restaurantId" = r."id"
    WHERE c."restaurantId" = ${restaurantId} AND c."externalInstanceId" = ${input.instanceName}
      AND c."webhookSecretHash" = ${hash} AND c."provider" = 'EVOLUTION'
      AND c."status" = 'CONNECTED' AND r."active" = true AND s."whatsappEnabled" = true
    FOR SHARE OF c, r, s
  `;
  return rows.length === 1;
}

async function lockSession(db: TenantDbClient, identity: Identity) {
  const { restaurantId, conversationKey } = identity;
  const [row] = await db.$queryRaw<SessionRow[]>`
    SELECT "phase", "activeEventKey", "lastMessageAt", ("expiresAt" <= CURRENT_TIMESTAMP) AS "expired"
    FROM "RestaurantWhatsappAiConversation"
    WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey} FOR UPDATE
  `;
  return row;
}

/** Internal foundation: no webhook registration, provider call, message send,
 * order or payment. Only trusted server code uses this capability.
 * A processing claim is never automatically replayed after a crash.
 */
export async function claimRestaurantWhatsappAiInbound(input: ConnectionInput, body: unknown) {
  const binding = { instanceName: input.instanceName, webhookToken: input.webhookToken };
  const restaurantId = await authorizeRestaurantWhatsappAiConnection(binding);
  if (restaurantId === null) return { status: 'REJECTED' } as const;
  const inbound = parseRestaurantWhatsappAiInbound(body, binding.instanceName, Math.floor(Date.now() / 1000));
  if (!inbound) return { status: 'REJECTED' } as const;
  const keys = deriveRestaurantWhatsappAiKeys({
    restaurantId, instance: binding.instanceName, webhookToken: binding.webhookToken,
    jid: inbound.jid, messageId: inbound.messageId,
  });
  if (!keys) return { status: 'REJECTED' } as const;
  const identity = { restaurantId, ...keys };
  const { conversationKey, eventKey } = identity;
  const result = await withTenantDbContext(restaurantId, async (db) => {
    if (!await connectionStillActive(db, restaurantId, binding)) return { status: 'REJECTED' } as const;
    await db.$executeRaw`
      INSERT INTO "RestaurantWhatsappAiConversation" ("restaurantId", "conversationKey", "expiresAt")
      VALUES (${restaurantId}, ${conversationKey}, CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute')
      ON CONFLICT ("restaurantId", "conversationKey") DO NOTHING
    `;
    const session = await lockSession(db, identity);
    if (!session) return { status: 'REJECTED' } as const;
    const [duplicate] = await db.$queryRaw<Array<{ status: string }>>`
      SELECT "status" FROM "RestaurantWhatsappAiInbound"
      WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
    `;
    if (duplicate) return { status: 'DUPLICATE' } as const;
    if (BigInt(inbound.timestamp) < session.lastMessageAt) return { status: 'STALE' } as const;
    let recovered = false;
    if (session.activeEventKey !== null) {
      if (!session.expired) return { status: 'BUSY' } as const;
      // Never retry an expired claim or assume an old external request was free.
      // Keep its reservation, invalidate the old capability, require human review.
      await abandonRestaurantWhatsappAiText(db, { restaurantId, eventKey: session.activeEventKey });
      const completed = await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiInbound" SET "status" = 'DONE', "completedAt" = CURRENT_TIMESTAMP
        WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
          AND "eventKey" = ${session.activeEventKey} AND "status" = 'PROCESSING'
      `;
      if (completed !== 1) throw new Error('Inconsistent expired WhatsApp AI claim.');
      await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiConversation" SET "phase" = 'HUMAN_HANDOFF', "activeEventKey" = NULL,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
      `;
      recovered = true;
    }
    const inserted = await db.$executeRaw`
      INSERT INTO "RestaurantWhatsappAiInbound" ("restaurantId", "eventKey", "conversationKey", "kind")
      VALUES (${restaurantId}, ${eventKey}, ${conversationKey}, ${inbound.kind})
      ON CONFLICT ("restaurantId", "eventKey") DO NOTHING
    `;
    if (inserted !== 1) return { status: 'DUPLICATE' } as const;
    // Human handoff remains sticky after idle expiry until authorized release.
    const phase: ConversationPhase = recovered ? 'HUMAN_HANDOFF' :
      session.expired && session.phase !== 'HUMAN_HANDOFF' ? 'AWAITING_ORDER' : session.phase;
    await db.$executeRaw`
      UPDATE "RestaurantWhatsappAiConversation" SET "activeEventKey" = ${eventKey}, "phase" = ${phase},
        "lastMessageAt" = ${BigInt(inbound.timestamp)}, "updatedAt" = CURRENT_TIMESTAMP,
        "expiresAt" = CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute'
      WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
    `;
    return { status: 'CLAIMED', phase } as const;
  });
  if (result.status !== 'CLAIMED') return result;
  return {
    status: 'CLAIMED' as const,
    phase: result.phase,
    kind: inbound.kind,
    // Functions keep ephemeral text and tenant credentials out of serializable state.
    readText: () => inbound.text,
    async prepareCatalog() {
      return prepareRestaurantWhatsappAiCatalog(binding, restaurantId);
    },
    async canRespond() {
      if (await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return false;
      return withTenantDbContext(restaurantId, async (db) => {
        if (!await connectionStillActive(db, restaurantId, binding)) return false;
        const session = await lockSession(db, identity);
        return Boolean(session && !session.expired && session.activeEventKey === eventKey);
      });
    },
    async reserveText() {
      // Audio needs a separate metered transcription path.
      if (inbound.kind !== 'TEXT' || result.phase === 'HUMAN_HANDOFF' ||
          await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return null;
      const reserved = await withTenantDbContext(restaurantId, async (db) => {
        if (!await connectionStillActive(db, restaurantId, binding)) return false;
        const session = await lockSession(db, identity);
        if (!session || session.expired || session.activeEventKey !== eventKey ||
            session.phase === 'HUMAN_HANDOFF') return false;
        return reserveRestaurantWhatsappAiText(db, identity);
      });
      if (!reserved) return null;
      return {
        settle: (usage: { inputTokens: number; outputTokens: number }) => settleRestaurantWhatsappAiText(identity, usage),
        markUncertain: () => settleRestaurantWhatsappAiText(identity, null),
      };
    },
    async finish(phase: ConversationPhase) {
      if (!isConversationPhase(phase)) return false;
      return withTenantDbContext(restaurantId, async (db) => {
        const session = await lockSession(db, identity);
        if (!session || session.activeEventKey !== eventKey ||
            (session.phase === 'HUMAN_HANDOFF' && phase !== 'HUMAN_HANDOFF')) return false;
        const [hold] = await db.$queryRaw<Array<{ status: string }>>`
          SELECT "status" FROM "RestaurantWhatsappAiReservation"
          WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
        `;
        if (hold?.status === 'HELD' || (hold?.status === 'UNCERTAIN' && phase !== 'HUMAN_HANDOFF')) return false;
        const completed = await db.$executeRaw`
          UPDATE "RestaurantWhatsappAiInbound" SET "status" = 'DONE', "completedAt" = CURRENT_TIMESTAMP
          WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
            AND "conversationKey" = ${conversationKey} AND "status" = 'PROCESSING'
        `;
        if (completed !== 1) throw new Error('Inconsistent WhatsApp AI conversation claim.');
        await db.$executeRaw`
          UPDATE "RestaurantWhatsappAiConversation" SET "activeEventKey" = NULL, "phase" = ${phase},
            "updatedAt" = CURRENT_TIMESTAMP,
            "expiresAt" = CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute'
          WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
        `;
        return true;
      });
    },
  };
}
