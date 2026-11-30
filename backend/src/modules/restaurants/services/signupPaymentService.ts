import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import prisma from '../../../config/prisma.js';
import {
  getPlatformPaymentClient,
  getPlatformPaymentRefundClient,
} from '../../billing/services/MercadoPagoClient.js';
import { TrialSignupError } from './trialSignupCredentials.js';
import { PLAN_CONFIG, isAvailablePlan } from '../../billing/config/planConfig.js';

const refPrefix = 'restaurant-signup:';
type SignupQuote = { id: string; monthlyFee: unknown };
type Payment = Awaited<ReturnType<ReturnType<typeof getPlatformPaymentClient>['get']>>;
export const signupGateway = {
  get: (id: string) => getPlatformPaymentClient().get({ id }),
  refund(id: string, remainingCents?: number) {
    const key =
      remainingCents === undefined
        ? 'signup-full-refund:' + id
        : 'signup-refund-balance:' + id + ':' + remainingCents;
    const request = {
      payment_id: id,
      requestOptions: { idempotencyKey: createHash('sha256').update(key).digest('hex') },
    };
    const client = getPlatformPaymentRefundClient();
    return remainingCents === undefined
      ? client.total(request)
      : client.create({ ...request, body: { amount: remainingCents / 100 } });
  },
};

function cents(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : NaN;
}
export function matchesSignupPayment(payment: Payment, id: string, quote: SignupQuote) {
  return (
    String(payment.id) === id &&
    payment.external_reference === refPrefix + quote.id &&
    payment.metadata?.signup_request_id === quote.id &&
    payment.currency_id === 'BRL' &&
    cents(quote.monthlyFee) > 0 &&
    cents(payment.transaction_amount) === cents(quote.monthlyFee) &&
    (process.env.NODE_ENV !== 'production' || payment.live_mode === true)
  );
}
function isFullyRefunded(payment: Payment) {
  return (
    payment.status === 'refunded' &&
    cents(payment.transaction_amount_refunded) === cents(payment.transaction_amount)
  );
}
function isPaid(payment: Payment) {
  return payment.status === 'approved' && Number(payment.transaction_amount_refunded ?? 0) === 0;
}

// The signed notification only identifies a resource. Use the platform collector's own API for financial evidence.
export async function reconcileSignupPayment(id: string) {
  if (!/^[1-9]\d{0,19}$/u.test(id)) return;
  const remote = await signupGateway.get(id);
  const requestId = remote.external_reference?.startsWith(refPrefix)
    ? remote.external_reference.slice(refPrefix.length)
    : '';
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu.test(requestId)) return;
  const row = await prisma.restaurantSignupRequest.findUnique({
    where: { id: requestId },
    select: { id: true, monthlyFee: true, paymentReference: true, status: true },
  });
  if (!row || !matchesSignupPayment(remote, id, row)) return;
  if (isFullyRefunded(remote) && row.paymentReference === id) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.restaurantSignupRequest.updateMany({
        where: {
          id: row.id,
          paymentReference: id,
          refundedAt: null,
          status: { in: ['PAID', 'PENDING', 'REJECTED'] },
        },
        data: {
          status: 'REJECTED',
          refundStatus: 'REFUNDED',
          refundedAt: new Date(),
          refundNextAttemptAt: null,
          passwordHash: null,
          menuItems: Prisma.DbNull,
        },
      });
      if (updated.count) await tx.trialSignupMenuAsset.deleteMany({ where: { requestId: row.id } });
    });
    return;
  }
  if (isPaid(remote)) {
    await prisma.restaurantSignupRequest.updateMany({
      where: { id: row.id, status: 'AWAITING_PAYMENT', trialDays: null, paymentReference: null },
      data: {
        status: 'PAID',
        paymentReference: id,
        paidAt: new Date(remote.date_approved || Date.now()),
      },
    });
  }
  if (remote.status !== 'approved' && !isFullyRefunded(remote)) return;
  // The primary payment may have been won by another webhook or the free offer selected concurrently.
  const saved = await prisma.restaurantSignupRequest.findUniqueOrThrow({
    where: { id: row.id },
    select: { paymentReference: true, trialDays: true },
  });
  if (saved.paymentReference === id || (saved.trialDays === null && !saved.paymentReference))
    return;
  await prisma.restaurantSignupUnappliedPayment.createMany({
    data: [{ paymentId: id, requestId: row.id }],
    skipDuplicates: true,
  });
  if (isFullyRefunded(remote)) {
    await prisma.restaurantSignupUnappliedPayment.updateMany({
      where: { paymentId: id, requestId: row.id, refundedAt: null },
      data: { refundStatus: 'REFUNDED', nextAttemptAt: null, refundedAt: new Date() },
    });
  }
}

export async function submitExistingSignup(email: string) {
  const row = await prisma.restaurantSignupRequest.findFirst({
    where: { email },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      status: true,
      plan: true,
      trialDays: true,
      monthlyFee: true,
      paymentReference: true,
      paidAt: true,
    },
  });
  if (row?.status === 'PENDING')
    return { requestId: row.id, status: row.status, trialDays: row.trialDays };
  if (row?.status === 'AWAITING_PAYMENT' && isAvailablePlan(row.plan)) {
    const trialDays = PLAN_CONFIG[row.plan].trialDays;
    await prisma.restaurantSignupRequest.updateMany({
      where: {
        id: row.id,
        status: 'AWAITING_PAYMENT',
        trialDays: null,
        paidAt: null,
        paymentReference: null,
      },
      data: { trialDays, status: 'PENDING', checkoutUrl: null },
    });
    const current = await prisma.restaurantSignupRequest.findUniqueOrThrow({
      where: { id: row.id },
      select: { status: true, trialDays: true },
    });
    return { requestId: row.id, ...current };
  }
  if (row?.status !== 'PAID' || !row.paymentReference || !row.paidAt)
    throw new TrialSignupError(
      409,
      'Aguarde a confirmação do pagamento antes de solicitar a abertura.',
    );
  const payment = await signupGateway.get(row.paymentReference);
  if (!matchesSignupPayment(payment, row.paymentReference, row) || !isPaid(payment))
    throw new TrialSignupError(409, 'O pagamento ainda não está confirmado.');
  const updated = await prisma.restaurantSignupRequest.updateMany({
    where: { id: row.id, status: 'PAID', paymentReference: row.paymentReference },
    data: { status: 'PENDING' },
  });
  if (!updated.count) {
    const latest = await prisma.restaurantSignupRequest.findUniqueOrThrow({
      where: { id: row.id },
      select: { status: true },
    });
    if (latest.status !== 'PENDING')
      throw new TrialSignupError(409, 'A situação do cadastro mudou. Consulte novamente.');
  }
  return { requestId: row.id, status: 'PENDING' as const };
}

export async function processSignupRefund(requestId: string) {
  const row = await prisma.restaurantSignupRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      status: true,
      refundStatus: true,
      monthlyFee: true,
      paidAt: true,
      paymentReference: true,
    },
  });
  if (
    !row ||
    row.status !== 'REJECTED' ||
    row.refundStatus === 'REFUNDED' ||
    !row.paidAt ||
    !row.paymentReference
  )
    return;
  await refundSignupBalance(row.paymentReference, row);
  await prisma.restaurantSignupRequest.updateMany({
    where: { id: row.id, status: 'REJECTED', refundStatus: 'FAILED' },
    data: { refundStatus: 'PENDING' },
  });
}

async function refundSignupBalance(id: string, quote: SignupQuote) {
  const remote = await signupGateway.get(id);
  if (!matchesSignupPayment(remote, id, quote))
    throw new Error('Evidência de pagamento divergente.');
  if (isFullyRefunded(remote)) return reconcileSignupPayment(id);
  if (remote.status !== 'approved') throw new Error('Pagamento indisponível para reembolso.');
  const processing = remote.refunds?.some(
    (refund) => refund.status === 'in_process' || refund.status === 'pending',
  );
  const refunded = cents(remote.transaction_amount_refunded ?? 0);
  const total = cents(remote.transaction_amount);
  if (!Number.isFinite(refunded) || refunded < 0 || refunded > total)
    throw new Error('Valor devolvido divergente.');
  if (!processing && refunded < total)
    await signupGateway.refund(id, refunded ? total - refunded : undefined);
  // Confirmation uses the paid resource independently of the refund creation response; webhooks use the same decision.
  await reconcileSignupPayment(id);
}

export async function drainSignupRefunds() {
  await Promise.all([drainRejectedSignupRefunds(), drainUnappliedSignupRefunds()]);
}

async function drainRejectedSignupRefunds() {
  const now = new Date();
  const eligible = {
    status: 'REJECTED' as const,
    refundStatus: { in: ['PENDING', 'FAILED'] },
    refundNextAttemptAt: { lte: now },
  };
  const due = await prisma.restaurantSignupRequest.findMany({
    where: eligible,
    orderBy: { refundNextAttemptAt: 'asc' },
    take: 12,
    select: { id: true },
  });
  for (const { id } of due) {
    const claimed = await prisma.restaurantSignupRequest.updateMany({
      where: { id, ...eligible },
      data: { refundNextAttemptAt: new Date(Date.now() + 5 * 60_000) },
    });
    if (!claimed.count) continue;
    try {
      await processSignupRefund(id);
    } catch {
      await prisma.restaurantSignupRequest.updateMany({
        where: { id, status: 'REJECTED', refundStatus: { in: ['PENDING', 'FAILED'] } },
        data: { refundStatus: 'FAILED', refundNextAttemptAt: new Date(Date.now() + 10 * 60_000) },
      });
    }
  }
}

async function drainUnappliedSignupRefunds() {
  const eligible = {
    refundStatus: { in: ['PENDING', 'FAILED'] },
    nextAttemptAt: { lte: new Date() },
  };
  const due = await prisma.restaurantSignupUnappliedPayment.findMany({
    where: eligible,
    orderBy: { nextAttemptAt: 'asc' },
    take: 12,
    select: {
      paymentId: true,
      request: { select: { id: true, monthlyFee: true, paymentReference: true, trialDays: true } },
    },
  });
  for (const { paymentId, request } of due) {
    const lease = new Date(Date.now() + 5 * 60_000);
    const claimed = await prisma.restaurantSignupUnappliedPayment.updateMany({
      where: { paymentId, ...eligible },
      data: { refundStatus: 'PENDING', nextAttemptAt: lease },
    });
    if (!claimed.count) continue;
    try {
      if (
        paymentId === request.paymentReference ||
        (request.trialDays === null && !request.paymentReference)
      ) {
        throw new Error('O pagamento não pode ser devolvido como excedente.');
      }
      await refundSignupBalance(paymentId, request);
    } catch {
      await prisma.restaurantSignupUnappliedPayment.updateMany({
        where: { paymentId, refundedAt: null, nextAttemptAt: lease },
        data: { refundStatus: 'FAILED', nextAttemptAt: new Date(Date.now() + 10 * 60_000) },
      });
    }
  }
}
