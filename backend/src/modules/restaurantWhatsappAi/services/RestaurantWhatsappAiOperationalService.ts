import { withTenantDbContext } from '../../../database/tenantDbContext.js';
import { restaurantWhatsappAiTransportEnabled } from '../domain/restaurantWhatsappAiTransportPolicy.js';
import { restaurantWhatsappAiBudgetLimits } from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { whatsappInboxEnabled } from '../domain/restaurantWhatsappAiInboxPolicy.js';
import { WHATSAPP_PIX_MARKERS, WHATSAPP_PIX_CANCEL_REQUESTED } from '../domain/restaurantWhatsappAiPixPolicy.js';

type QueueSummary = {
  pending: bigint; processing: bigint; processed: bigint; discarded: bigint; uncertain: bigint;
  expiredPending: bigint; expiredProcessing: bigint;
};
type InboxSummary = { accepted: bigint; uncertain: bigint; notSent: bigint; processing: bigint };
type ReservationSummary = {
  settledMicros: bigint; heldMicros: bigint; uncertainMicros: bigint;
  unresolvedCount: bigint;
};

/** Read-only tenant metrics. No chat content, contacts, provider IDs, credentials,
 * platform spending, or operations that can resend messages or release holds. */
export async function readWhatsappAiOperationalStatus(restaurantId: number) {
  return withTenantDbContext(restaurantId, async db => {
    const [clock] = await db.$queryRaw<Array<{ now: Date; period: string }>>`
      SELECT CURRENT_TIMESTAMP AS "now", to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM') AS "period"`;
    if (!clock) throw new Error('Operational clock unavailable');
    const settings = await db.restaurantSettings.findUnique({
      where: { restaurantId }, select: { whatsappEnabled: true, whatsappAiEnabled: true },
    });
    const [connection] = await db.$queryRaw<Array<{ connected: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM "RestaurantWhatsappConnection"
        WHERE "restaurantId"=${restaurantId} AND "provider"='EVOLUTION' AND "status"='CONNECTED') AS connected`;
    const [queue] = await db.$queryRaw<QueueSummary[]>`
      SELECT COUNT(*) FILTER (WHERE "status"='PENDING') AS pending,
        COUNT(*) FILTER (WHERE "status"='PROCESSING') AS processing,
        COUNT(*) FILTER (WHERE "status"='DONE' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '24 hours') AS processed,
        COUNT(*) FILTER (WHERE "status"='DISCARDED' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '24 hours') AS discarded,
        COUNT(*) FILTER (WHERE "status"='UNCERTAIN' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '24 hours') AS uncertain,
        COUNT(*) FILTER (WHERE "status"='PENDING' AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '5 minutes') AS "expiredPending",
        COUNT(*) FILTER (WHERE "status"='PROCESSING' AND "leaseUntil"<CURRENT_TIMESTAMP) AS "expiredProcessing"
      FROM "RestaurantWhatsappAiTransport" WHERE "restaurantId"=${restaurantId}`;
    const [inbox] = await db.$queryRaw<InboxSummary[]>`
      SELECT COUNT(*) FILTER (WHERE "status"='ACCEPTED') AS accepted,
        COUNT(*) FILTER (WHERE "status"='UNCERTAIN') AS uncertain,
        COUNT(*) FILTER (WHERE "status"='NOT_SENT') AS "notSent",
        COUNT(*) FILTER (WHERE "status"='PROCESSING') AS processing
      FROM "RestaurantWhatsappAiInboxMessage" WHERE "restaurantId"=${restaurantId}
        AND "direction"='MANUAL' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '24 hours'`;
    const [budget] = await db.$queryRaw<Array<{ limitMicros: bigint; encumberedMicros: bigint }>>`
      SELECT "limitMicros","encumberedMicros" FROM "RestaurantWhatsappAiTenantBudget"
      WHERE "restaurantId"=${restaurantId} AND "period"=${clock.period}`;
    const [usage] = await db.$queryRaw<ReservationSummary[]>`
      SELECT COALESCE(SUM("chargedMicros") FILTER (WHERE "status"='SETTLED' AND "period"=${clock.period}),0)::bigint AS "settledMicros",
        COALESCE(SUM("reservedMicros") FILTER (WHERE "status"='HELD' AND "period"=${clock.period}),0)::bigint AS "heldMicros",
        COALESCE(SUM("reservedMicros") FILTER (WHERE "status"='UNCERTAIN' AND "period"=${clock.period}),0)::bigint AS "uncertainMicros",
        COUNT(*) FILTER (WHERE "status"='UNCERTAIN' OR ("status"='HELD' AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '5 minutes')) AS "unresolvedCount"
      FROM "RestaurantWhatsappAiReservation" WHERE "restaurantId"=${restaurantId}`;
    // Only the safety pause boolean is shared; never disclose platform usage or limits.
    const [pause] = await db.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM "RestaurantWhatsappAiPlatformBudget" WHERE "blocked") AS blocked`;
    const pixPending = await db.orderPaymentAttempt.count({ where: {
      restaurantId, method: 'PIX', provider: 'MERCADO_PAGO', providerStatus: { in: WHATSAPP_PIX_MARKERS },
      status: { in: ['PENDING','PROCESSING'] },
      order: { restaurantId, whatsappPixCheckout: true, paid: false,
        OR: [{status:{not:'CANCELADO'}},{pixPaymentId:null}] },
    } });
    const pixCancellation = await db.orderPaymentAttempt.count({ where: {
      restaurantId, method: 'PIX', provider: 'MERCADO_PAGO', providerStatusDetail: WHATSAPP_PIX_CANCEL_REQUESTED,
      status: 'PROCESSING', order: { restaurantId, whatsappPixCheckout: true, paid: false },
    } });
    const refundsProcessing = await db.order.count({where:{
      restaurantId, whatsappPixCheckout:true, refundStatus:'PROCESSING',
    }});
    const limits = restaurantWhatsappAiBudgetLimits();
    const cap = limits ? (budget && budget.limitMicros < limits.tenant ? budget.limitMicros : limits.tenant) : null;
    const committed = budget?.encumberedMicros ?? 0n;
    if (!queue || !inbox || !usage || !pause) throw new Error('Operational aggregates unavailable');
    return {
      asOf: clock.now.toISOString(),
      channelEnabled: settings?.whatsappEnabled === true,
      aiPreferenceEnabled: settings?.whatsappAiEnabled === true,
      connected: connection?.connected === true,
      transportPilotEnabled: restaurantWhatsappAiTransportEnabled(restaurantId),
      inboxPilotEnabled: whatsappInboxEnabled(restaurantId),
      queue: {
        pending:Number(queue.pending), processing:Number(queue.processing), processed24h:Number(queue.processed),
        discarded24h:Number(queue.discarded), uncertain24h:Number(queue.uncertain),
        expiredPending:Number(queue.expiredPending), expiredProcessing:Number(queue.expiredProcessing),
      },
      manual24h: { accepted:Number(inbox.accepted), uncertain:Number(inbox.uncertain),
        notSent:Number(inbox.notSent), processing:Number(inbox.processing) },
      budget: {
        period:clock.period, currency:'USD' as const, limitMicros:cap?.toString()??null,
        committedMicros:committed.toString(), settledMicros:usage.settledMicros.toString(),
        heldMicros:usage.heldMicros.toString(), uncertainMicros:usage.uncertainMicros.toString(),
        unresolvedCount:Number(usage.unresolvedCount), inferencePaused:pause.blocked,
      },
      payments: { pixPending, pixCancellation, refundsProcessing },
    };
  });
}
