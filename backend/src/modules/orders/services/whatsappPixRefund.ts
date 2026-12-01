import { OrderRefundStatus, OrderPaymentAttemptStatus, OrderStatus, PaymentMethod } from '@prisma/client';
import { withTenantDbContext, type TenantDbClient } from '../../../database/tenantDbContext.js';
import { refundBoundMercadoPagoPix, type BoundPix } from '../../payments/providers/whatsappPixFinancialMutation.js';
import { mercadoPagoConnectionFingerprint } from '../../restaurantSettings/services/RestaurantPaymentCredentialsService.js';
import { isMercadoPagoPixId, WHATSAPP_PIX_LINKED } from '../../restaurantWhatsappAi/domain/restaurantWhatsappAiPixPolicy.js';

type Options = { idempotencyKey?: string | null; reconcileOnly?: boolean; verifyExistingRefund?: boolean };
type RefundOrder = {
  id: number; restaurantId: number; creationRequestKey: string | null;
  pixPaymentId: string | null; total: unknown;
};
type Gateway = typeof refundBoundMercadoPagoPix;

export function whatsappPixRefundEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_PIX_CANCELLATION_ENABLED === 'true';
}

function positiveId(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

async function boundPix(db: TenantDbClient, order: RefundOrder, late: boolean): Promise<BoundPix | null> {
  if (!order.creationRequestKey || !isMercadoPagoPixId(order.pixPaymentId)) return null;
  const attempts = await db.orderPaymentAttempt.findMany({
    where: { restaurantId: order.restaurantId, orderId: order.id }, take: 2,
  });
  if (attempts.length !== 1) return null;
  const attempt = attempts[0];
  const totalCents = Math.round(Number(order.total) * 100);
  const terminalStatuses: OrderPaymentAttemptStatus[] = [
    OrderPaymentAttemptStatus.CANCELED, OrderPaymentAttemptStatus.DECLINED, OrderPaymentAttemptStatus.EXPIRED,
  ];
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0 ||
      attempt.method !== PaymentMethod.PIX || attempt.provider !== 'MERCADO_PAGO' ||
      (late ? !terminalStatuses.includes(attempt.status) : attempt.status !== OrderPaymentAttemptStatus.APPROVED) ||
      attempt.providerStatus !== WHATSAPP_PIX_LINKED || attempt.providerPaymentId !== order.pixPaymentId ||
      attempt.idempotencyKey !== order.creationRequestKey || !attempt.whatsappPixAccountFingerprint ||
      Math.round(Number(attempt.amount) * 100) !== totalCents) return null;
  const settings = await db.restaurantSettings.findUnique({
    where: { restaurantId: order.restaurantId },
    select: { mercadoPagoPublicKey: true, mercadoPagoConnectionId: true, mercadoPagoAccessToken: true, pixProvider: true },
  });
  if (settings?.pixProvider !== 'MERCADO_PAGO' || !settings.mercadoPagoAccessToken ||
      mercadoPagoConnectionFingerprint(settings) !== attempt.whatsappPixAccountFingerprint) return null;
  return {
    restaurantId: order.restaurantId, orderId: order.id, paymentId: order.pixPaymentId,
    connection: attempt.whatsappPixAccountFingerprint, totalCents,
  };
}

/** Invoked only after the existing authorized cancellation workflow has
 * persisted its PROCESSING claim. Never trust the caller's amount or payment ID. */
export async function refundClaimedWhatsappPix(
  restaurantId: number, orderId: number, options: Options, gateway: Gateway = refundBoundMercadoPagoPix,
): Promise<string | null> {
  if (!positiveId(restaurantId) || !positiveId(orderId) ||
      options.idempotencyKey !== `order-refund-${restaurantId}-${orderId}`) return null;
  const key = options.idempotencyKey;
  const reconcileOnly = options.reconcileOnly === true || options.verifyExistingRefund === true;
  if (!reconcileOnly && !whatsappPixRefundEnabled()) return null;
  try {
    const binding = await withTenantDbContext(restaurantId, async db => {
      const order = await db.order.findFirst({
        where: { id: orderId, restaurantId, whatsappPixCheckout: true, paymentMethod: PaymentMethod.PIX,
          payOnDelivery: false, paid: true, refundStatus: OrderRefundStatus.PROCESSING,
          refundIdempotencyKey: key, status: { notIn: [OrderStatus.CANCELADO, OrderStatus.ENTREGUE] } },
      });
      return order ? boundPix(db, order, false) : null;
    });
    if (!binding) return null;
    return await gateway(binding, { idempotencyKey: key, reconcileOnly });
  } catch { return null; }
}

/** Separate late-payment lifecycle. Only trusted, provider-verified payment
 * finalization or the authorized admin reconciliation path calls this service.
 * A prior uncertain dispatch may only be queried. Inventory is never touched. */
export async function reconcileLateWhatsappPix(
  restaurantId: number, orderId: number, paymentId: string, gateway: Gateway = refundBoundMercadoPagoPix,
): Promise<boolean> {
  if (!positiveId(restaurantId) || !positiveId(orderId) || !isMercadoPagoPixId(paymentId)) return false;
  const key = `late-order-refund-${restaurantId}-${orderId}`;
  const where = { id: orderId, restaurantId, whatsappPixCheckout: true, paymentMethod: PaymentMethod.PIX,
    payOnDelivery: false, status: OrderStatus.CANCELADO, paid: false, pixPaymentId: paymentId };
  try {
    const prepared = await withTenantDbContext(restaurantId, async db => {
      await db.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
      const order = await db.order.findFirst({ where });
      if (!order) return null;
      if (order.refundStatus === OrderRefundStatus.SUCCEEDED) {
        return order.refundIdempotencyKey === key && order.refundProvider === 'MERCADO_PAGO' && order.refundExternalId
          ? { done: true } as const : null;
      }
      const binding = await boundPix(db, order, true);
      if (!binding) return null;
      if (order.refundStatus === OrderRefundStatus.PROCESSING) {
        return order.refundIdempotencyKey === key ? { done: false, binding, reconcileOnly: true } as const : null;
      }
      // Historic failed/foreign claims require operator review, never a new POST.
      if (order.refundStatus !== OrderRefundStatus.NOT_REQUESTED || order.refundIdempotencyKey ||
          !whatsappPixRefundEnabled()) return null;
      const claimed = await db.order.updateMany({
        where: { ...where, refundStatus: OrderRefundStatus.NOT_REQUESTED, refundIdempotencyKey: null },
        data: { refundStatus: OrderRefundStatus.PROCESSING, refundRequestedAt: new Date(), refundIdempotencyKey: key,
          refundFailureReason: null, refundProvider: null, refundExternalId: null },
      });
      return claimed.count === 1 ? { done: false, binding, reconcileOnly: false } as const : null;
    });
    if (!prepared) return false;
    if (prepared.done) return true;
    const externalId = await gateway(prepared.binding, {
      idempotencyKey: key,
      reconcileOnly: prepared.reconcileOnly || !whatsappPixRefundEnabled(),
    });
    if (!externalId) return false;
    return withTenantDbContext(restaurantId, async db => {
      const saved = await db.order.updateMany({
        where: { ...where, refundStatus: OrderRefundStatus.PROCESSING, refundIdempotencyKey: key },
        data: { refundStatus: OrderRefundStatus.SUCCEEDED, refundedAt: new Date(), refundFailureReason: null,
          refundProvider: 'MERCADO_PAGO', refundExternalId: externalId },
      });
      if (saved.count === 1) {
        await db.auditLog.create({ data: { restaurantId, action: 'WHATSAPP_LATE_PIX_REFUNDED',
          resource: 'Order:' + orderId, metadata: { source: 'RESTAURANT_WHATSAPP_AI' } } });
        return true;
      }
      const latest = await db.order.findFirst({ where });
      return latest?.refundStatus === OrderRefundStatus.SUCCEEDED &&
        latest.refundIdempotencyKey === key && latest.refundProvider === 'MERCADO_PAGO' &&
        latest.refundExternalId === externalId;
    });
  } catch { return false; }
}
