import { whatsappPixRefundEnabled } from './whatsappPixRefund.js';
import {
  OrderRefundStatus,
  OrderStatus,
  PaymentMethod,
  TableBillItemFinancialStatus,
  TableOrderFinancialStatus,
  TablePaymentIntentStatus,
  type Prisma,
} from '@prisma/client';
import prisma from '../../../config/prisma.js';
import orderRepository from '../repositories/OrderRepository.js';
import { releaseCouponRedemptionForOrder } from './couponRedemptionLifecycle.js';
import refundOrderPaymentService, {
  AutomaticRefundError,
  type RefundProviderReceipt,
} from './RefundOrderPaymentService.js';
import { restoreOrderItemsStock } from './restoreOrderItemsStock.js';
import orderCapacityQueueService from './OrderCapacityQueueService.js';
import { notifyCustomerOrderStatusChanged } from '../../../services/customerNotifier.js';
import { lockTablePaymentSession } from '../../tableAccount/services/tablePaymentLedger.js';
import {
  efiOpenFinanceOrderReference,
  findEfiOpenFinancePayment,
  parseEfiOpenFinancePaymentId,
} from '../../payments/providers/efiOpenFinance.js';

type CancellationOrder = NonNullable<Awaited<ReturnType<typeof orderRepository.findById>>>;

const DIGITAL_PAYMENT_METHODS = new Set<string>([PaymentMethod.PIX, PaymentMethod.CARTAO]);

export class OrderCancellationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderCancellationError';
  }
}

export function getPublicOrderCancellationErrorMessage(error: unknown, fallback: string) {
  if (error instanceof OrderCancellationError || error instanceof AutomaticRefundError) {
    return error.message;
  }

  return fallback;
}

export function isOrderPaidOnDelivery(order: {
  payOnDelivery?: boolean | null;
  observation?: string | null;
}) {
  return order.payOnDelivery === true;
}

export function requiresAutomaticOrderRefund(order: {
  paid?: boolean | null;
  payOnDelivery?: boolean | null;
  paymentMethod?: PaymentMethod | string | null;
  observation?: string | null;
}) {
  return (
    order.paid === true &&
    !isOrderPaidOnDelivery(order) &&
    DIGITAL_PAYMENT_METHODS.has(String(order.paymentMethod || '').toUpperCase())
  );
}

export type CancelOrderWorkflowResult = {
  order: CancellationOrder;
  refunded: boolean;
};

class CancelOrderWorkflowService {
  private async enqueueCancellationNotice(tx: Prisma.TransactionClient, order: CancellationOrder) {
    await notifyCustomerOrderStatusChanged({
      restaurantId: order.restaurantId,
      customerPhone: order.user?.phone,
      customerName: order.user?.name || order.participant?.displayName,
      restaurantName: order.restaurant?.name,
      restaurantWhatsapp: order.restaurant?.whatsapp,
      orderId: order.id,
      publicId: order.publicId,
      orderType: order.type,
      status: OrderStatus.CANCELADO,
    }, tx);
  }

  private buildIdempotencyKey(order: Pick<CancellationOrder, 'id' | 'restaurantId'>) {
    return `order-refund-${order.restaurantId}-${order.id}`;
  }

  private async ensureTableLedgerPaymentCanCancel(
    order: CancellationOrder,
    db: Pick<Prisma.TransactionClient, 'tablePaymentAllocation'> = prisma,
  ) {
    if (!order.tableSessionId) return;

    const allocation = await db.tablePaymentAllocation.findFirst({
      where: {
        restaurantId: order.restaurantId,
        tableSessionId: order.tableSessionId,
        tableBillItem: {
          orderId: order.id,
          restaurantId: order.restaurantId,
          tableSessionId: order.tableSessionId,
        },
        paymentIntent: {
          status: {
            in: [
              TablePaymentIntentStatus.PAID,
              TablePaymentIntentStatus.RESERVED,
              TablePaymentIntentStatus.PROCESSING,
            ],
          },
        },
      },
      select: {
        paymentIntentId: true,
        paymentIntent: {
          select: {
            publicId: true,
            method: true,
            provider: true,
            status: true,
          },
        },
      },
    });

    if (!allocation) return;

    if (allocation.paymentIntent.status !== TablePaymentIntentStatus.PAID) {
      throw new OrderCancellationError(
        'Este pedido possui um pagamento da mesa reservado ou em processamento. Concilie ou cancele esse pagamento antes de cancelar o pedido.',
      );
    }

    // Pagamentos da conta da mesa possuem ledger próprio e podem abranger mais
    // de um item/pedido. O fluxo genérico de Order não pode cancelar o pedido
    // antes de o pagamento da mesa ser estornado, pois isso retiraria o item
    // da contabilização sem devolver o valor ao cliente.
    throw new OrderCancellationError(
      'Este pedido já foi pago pela conta da mesa. Estorne primeiro o pagamento confirmado da mesa e só depois cancele o pedido.',
    );
  }

  private async ensureOpenFinanceCanCancel(order: CancellationOrder) {
    if (
      order.paid === true ||
      String(order.paymentMethod || '').toUpperCase() !== PaymentMethod.PIX
    ) {
      return;
    }

    const identifier = parseEfiOpenFinancePaymentId(order.pixPaymentId);
    if (!identifier) return;

    try {
      const remote = await findEfiOpenFinancePayment({
        identifier,
        reference: efiOpenFinanceOrderReference(order.restaurantId, order.id),
        createdAt: order.createdAt,
      });
      const status = String(remote?.status || 'pendente')
        .trim()
        .toLowerCase();

      if (status === 'aceito') {
        throw new OrderCancellationError(
          'A Efí já confirmou este pagamento. Aguarde a conciliação antes de cancelar o pedido.',
        );
      }
    } catch (error) {
      if (error instanceof OrderCancellationError) throw error;
      throw new OrderCancellationError(
        'Não foi possível confirmar o estado do Open Finance na Efí. O pedido foi preservado para evitar cobrança após o cancelamento.',
      );
    }
  }

  private async cancelWithoutRefund(order: CancellationOrder): Promise<CancelOrderWorkflowResult> {
    if (order.status === OrderStatus.CANCELADO) {
      return { order, refunded: false };
    }

    if(order.whatsappPixCheckout) throw new OrderCancellationError('Concilie o Pix original antes de cancelar este pedido.');
    await this.ensureOpenFinanceCanCancel(order);

    try {
      const cancelledOrder = await prisma.$transaction(async (tx) => {
        if (order.tableSessionId) {
          // Payments and cancellations must inspect the same ledger under the
          // session lock. A partial payment does not set Order.paid to true.
          await lockTablePaymentSession(tx, order.restaurantId, order.tableSessionId);
          await this.ensureTableLedgerPaymentCanCancel(order, tx);
        }
        if (order.type === 'RETIRADA') {
          // Serialize with pickup charge reservation and cash confirmation.
          await tx.$queryRaw`
            SELECT "id" FROM "Order" WHERE "id" = ${order.id}
              AND "restaurantId" = ${order.restaurantId} FOR UPDATE
          `;
          const payments = await tx.$queryRaw<Array<{ status: string }>>`
            SELECT "status" FROM "DeliveryPayment"
            WHERE "orderId" = ${order.id} AND "restaurantId" = ${order.restaurantId}
          `;
          if (
            payments.some(
              (payment) => !['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(payment.status),
            )
          ) {
            throw new OrderCancellationError(
              'Concilie a cobrança da retirada antes de cancelar o pedido. O pagamento pode estar em processamento.',
            );
          }
        }
        const canceledAt = new Date();
        const updated = await orderRepository.updateStatusIfCurrent(
          order.id,
          OrderStatus.CANCELADO,
          order.restaurantId,
          { status: order.status, paid: order.paid },
          tx,
        );

        await restoreOrderItemsStock(tx, order);
        await releaseCouponRedemptionForOrder(order.id, order.restaurantId, tx);
        if (order.tableSessionId) {
          await tx.tableBillItem.updateMany({
            where: {
              orderId: order.id,
              restaurantId: order.restaurantId,
              canceledAt: null,
            },
            data: {
              canceledAt,
              cancellationReason: 'Pedido cancelado',
            },
          });
        }
        await this.enqueueCancellationNotice(tx, updated as CancellationOrder);
        return updated;
      });

      return { order: cancelledOrder as CancellationOrder, refunded: false };
    } catch (error) {
      const latest = await orderRepository.findById(order.id, order.restaurantId);
      if (latest?.status === OrderStatus.CANCELADO) {
        return { order: latest as CancellationOrder, refunded: false };
      }
      throw error;
    }
  }

  private async finalizeSucceededRefund(
    order: CancellationOrder,
  ): Promise<CancelOrderWorkflowResult> {
    if (order.status === OrderStatus.CANCELADO) {
      return { order, refunded: true };
    }

    if (order.status === OrderStatus.ENTREGUE) {
      throw new OrderCancellationError(
        'O pagamento já foi estornado, mas o pedido entregue exige conciliação administrativa. Nenhuma movimentação de estoque foi realizada.',
      );
    }

    try {
      const cancelledOrder = await prisma.$transaction(async (tx) => {
        const reconciledAt = order.refundedAt || new Date();
        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            restaurantId: order.restaurantId,
            refundStatus: OrderRefundStatus.SUCCEEDED,
            status: { notIn: [OrderStatus.CANCELADO, OrderStatus.ENTREGUE] },
          },
          data: {
            status: OrderStatus.CANCELADO,
            ...(order.tableSessionId
              ? { tableFinancialStatus: TableOrderFinancialStatus.REFUNDED }
              : {}),
          },
        });

        if (result.count !== 1) {
          throw new OrderCancellationError('O cancelamento do pedido precisa ser conciliado.');
        }

        await restoreOrderItemsStock(tx, order);
        await releaseCouponRedemptionForOrder(order.id, order.restaurantId, tx);
        if (order.tableSessionId) {
          await tx.tableBillItem.updateMany({
            where: {
              orderId: order.id,
              restaurantId: order.restaurantId,
              canceledAt: null,
            },
            data: {
              financialStatus: TableBillItemFinancialStatus.REFUNDED,
              refundedAt: reconciledAt,
              canceledAt: reconciledAt,
              cancellationReason: 'Pedido cancelado após estorno',
            },
          });
        }

        const updated = await orderRepository.findById(order.id, order.restaurantId, tx);
        if (!updated) {
          throw new OrderCancellationError('Pedido não encontrado após o cancelamento.');
        }
        await this.enqueueCancellationNotice(tx, updated as CancellationOrder);
        return updated;
      });

      return { order: cancelledOrder as CancellationOrder, refunded: true };
    } catch (error) {
      const latest = await orderRepository.findById(order.id, order.restaurantId);
      if (
        latest?.status === OrderStatus.CANCELADO &&
        latest.refundStatus === OrderRefundStatus.SUCCEEDED
      ) {
        return { order: latest as CancellationOrder, refunded: true };
      }
      throw error;
    }
  }

  private async persistRefundSucceeded(
    order: CancellationOrder,
    idempotencyKey: string,
    receipt: RefundProviderReceipt,
  ) {
    const result = await prisma.order.updateMany({
      where: {
        id: order.id,
        restaurantId: order.restaurantId,
        paid: true,
        refundStatus: OrderRefundStatus.PROCESSING,
        refundIdempotencyKey: idempotencyKey,
      },
      data: {
        refundStatus: OrderRefundStatus.SUCCEEDED,
        refundedAt: new Date(),
        refundFailureReason: null,
        refundProvider: receipt.provider,
        refundExternalId: receipt.externalId,
      },
    });

    if (result.count === 1) {
      return;
    }

    const latest = await orderRepository.findById(order.id, order.restaurantId);
    if (latest?.refundStatus === OrderRefundStatus.SUCCEEDED) {
      return;
    }

    console.error('[ORDER_REFUND_RECONCILIATION_REQUIRED]', {
      orderId: order.id,
      restaurantId: order.restaurantId,
      provider: receipt.provider,
      externalId: receipt.externalId,
    });
    throw new OrderCancellationError(
      'O provedor confirmou o estorno, mas a atualização do pedido ficou em conciliação. Não repita o estorno; contate o suporte.',
    );
  }

  private async markRefundFailed(
    order: CancellationOrder,
    idempotencyKey: string,
    error: AutomaticRefundError,
  ) {
    const result = await prisma.order.updateMany({
      where: {
        id: order.id,
        restaurantId: order.restaurantId,
        refundStatus: OrderRefundStatus.PROCESSING,
        refundIdempotencyKey: idempotencyKey,
      },
      data: {
        refundStatus: OrderRefundStatus.FAILED,
        refundFailureReason: error.message,
        refundProvider: null,
        refundExternalId: null,
      },
    });

    if (result.count !== 1) {
      console.error('[ORDER_REFUND_FAILURE_STATE_NOT_PERSISTED]', {
        orderId: order.id,
        restaurantId: order.restaurantId,
      });
    }
  }

  private async refundAndCancel(order: CancellationOrder): Promise<CancelOrderWorkflowResult> {
    if (order.whatsappPixCheckout && order.refundStatus !== OrderRefundStatus.PROCESSING &&
        order.refundStatus !== OrderRefundStatus.SUCCEEDED && !whatsappPixRefundEnabled()) {
      throw new OrderCancellationError('O estorno do Pix do WhatsApp ainda não está liberado. Nenhuma devolução foi solicitada.');
    }
    if (order.refundStatus === OrderRefundStatus.SUCCEEDED) {
      return this.finalizeSucceededRefund(order);
    }

    const previousRefundStatus = order.refundStatus;
    const idempotencyKey =
      String(order.refundIdempotencyKey || '').trim() || this.buildIdempotencyKey(order);
    const reconcileOnly = previousRefundStatus === OrderRefundStatus.PROCESSING;
    const claim = reconcileOnly
      ? { count: 1 }
      : await prisma.order.updateMany({
          where: {
            id: order.id,
            restaurantId: order.restaurantId,
            status: order.status,
            paid: true,
            refundStatus: previousRefundStatus,
          },
          data: {
            refundStatus: OrderRefundStatus.PROCESSING,
            refundRequestedAt: new Date(),
            refundFailureReason: null,
            refundIdempotencyKey: idempotencyKey,
            refundProvider: null,
            refundExternalId: null,
          },
        });

    if (claim.count !== 1) {
      const latest = await orderRepository.findById(order.id, order.restaurantId);
      if (latest?.refundStatus === OrderRefundStatus.SUCCEEDED) {
        return this.finalizeSucceededRefund(latest as CancellationOrder);
      }
      if (latest?.refundStatus === OrderRefundStatus.PROCESSING) {
        throw new OrderCancellationError(
          'O estorno deste pedido já está em processamento. Aguarde a atualização antes de tentar novamente.',
        );
      }
      if (latest?.status === OrderStatus.CANCELADO) {
        throw new OrderCancellationError(
          'O pedido foi cancelado por outro processo, mas o estorno automático não está confirmado. Contate o suporte.',
        );
      }
      throw new OrderCancellationError(
        'O pedido foi atualizado por outro processo. Atualize a tela e tente novamente.',
      );
    }

    let receipt: RefundProviderReceipt;
    try {
      receipt = await refundOrderPaymentService.execute(order, {
        idempotencyKey,
        reconcileOnly,
        verifyExistingRefund: previousRefundStatus === OrderRefundStatus.FAILED,
      });
    } catch (error) {
      const safeError =
        error instanceof AutomaticRefundError
          ? error
          : new AutomaticRefundError(
              'O provedor de pagamento não confirmou o estorno. O pedido não foi cancelado e pode ser tentado novamente.',
            );
      if (!order.whatsappPixCheckout && !reconcileOnly && safeError.code !== 'REFUND_PENDING') {
        await this.markRefundFailed(order, idempotencyKey, safeError);
      }
      throw safeError;
    }

    // O sucesso financeiro é persistido antes do CAS do cancelamento. Se a etapa
    // operacional falhar, uma repetição apenas conclui o cancelamento e nunca
    // chama o provedor novamente.
    await this.persistRefundSucceeded(order, idempotencyKey, receipt);
    const refundedOrder = await orderRepository.findById(order.id, order.restaurantId);
    if (!refundedOrder) {
      throw new OrderCancellationError(
        'O estorno foi confirmado, mas o pedido precisa de conciliação. Não repita o estorno; contate o suporte.',
      );
    }
    return this.finalizeSucceededRefund(refundedOrder as CancellationOrder);
  }

  async execute(order: CancellationOrder): Promise<CancelOrderWorkflowResult> {
    await this.ensureTableLedgerPaymentCanCancel(order);

    const result = !requiresAutomaticOrderRefund(order)
      ? await this.cancelWithoutRefund(order)
      : await this.refundAndCancel(order);
    if (result.order.status === OrderStatus.CANCELADO) {
      await orderCapacityQueueService.drainAfterCapacityChange(result.order.restaurantId);
    }
    return result;
  }
}

export default new CancelOrderWorkflowService();
