import { Prisma, type RestaurantSignupRequest } from '@prisma/client';
import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import { restaurantCategorySchema } from '../../../validators/RestaurantValidator.js';
import adminPortalAccess from '../../adminPortal/services/AdminPortalAccessService.js';
import { addBillingMonth, invoicePeriodFromDueDate } from '../../billing/utils/billingCycle.js';
import { initializeRestaurantStorefront } from '../../restaurants/services/initializeRestaurantStorefront.js';
import { initialStorefronts } from '../../restaurants/services/initialStorefronts.js';
import { menuOwnerKey, portalKeyFor } from '../../restaurants/services/trialSignupCredentials.js';
import { reviewedTrialItemsSchema } from '../../restaurants/services/trialSignupMenuStore.js';
import { matchesSignupPayment, signupGateway } from '../../restaurants/services/signupPaymentService.js';
import { conflict, notFound } from '../domain/superAdminErrors.js';
import superAdminRepository, { type AuditContext } from '../repositories/SuperAdminRepository.js';
import { parseSuperAdminPayload, requireSuperAdminActor } from './superAdminServiceSupport.js';

const decision = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('APPROVED') }),
  z.strictObject({ decision: z.literal('REJECTED'), reason: z.string().trim().min(3).max(500) }),
]);
const queueQuery = z.strictObject({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING'), cursor: z.uuid().optional(),
});
const publicFields = {
  id: true, restaurantName: true, ownerName: true, email: true, whatsapp: true, category: true,
  status: true, plan: true, monthlyFee: true, paidAt: true, createdAt: true, decidedAt: true,
  rejectionReason: true, refundStatus: true, restaurantId: true,
} as const;

async function openPaidRestaurant(tx: Prisma.TransactionClient, request: RestaurantSignupRequest, context: AuditContext, openedAt: Date) {
  if (!request.passwordHash || !request.paidAt || !request.paymentReference) throw conflict('Cadastro ou pagamento incompleto.');
  const category = restaurantCategorySchema.parse(request.category);
  const branding = initialStorefronts[category];
  const sameEmail = { equals: request.email, mode: 'insensitive' as const };
  const existingUser = await tx.user.findFirst({ where: { email: sameEmail }, select: { id: true } });
  const existingRestaurant = await tx.restaurant.findFirst({ where: { email: sameEmail }, select: { id: true } });
  if (existingUser || existingRestaurant) throw conflict('Este e-mail já está associado a uma conta.');
  const stem = request.restaurantName.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-').slice(0, 42).replace(/^-+|-+$/gu, '') || 'restaurante';
  const restaurant = await tx.restaurant.create({ data: {
    name: request.restaurantName, slug: stem + '-' + request.id.replaceAll('-', '').slice(0, 16),
    email: request.email, whatsapp: request.whatsapp, logo: branding.logo, coverImage: branding.coverImage,
  } });
  await tx.$executeRaw`UPDATE "Restaurant" SET "category" = ${category} WHERE id = ${restaurant.id}`;
  await tx.user.create({ data: {
    name: request.ownerName, email: request.email, password: request.passwordHash, role: 'ADMIN', active: true,
    mustChangePassword: false, emailVerifiedAt: openedAt, emailVerificationRequired: true, restaurantId: restaurant.id,
  } });
  const menu = request.menuItems === null ? undefined : {
    items: reviewedTrialItemsSchema.parse(request.menuItems), requestId: request.id, ownerKey: menuOwnerKey(request.email),
  };
  await initializeRestaurantStorefront(tx, restaurant.id, category, menu);
  await tx.subscription.create({ data: {
    restaurantId: restaurant.id, plan: request.plan, status: 'ATIVA',
    currentPeriodStart: openedAt, currentPeriodEnd: addBillingMonth(openedAt),
  } });
  await tx.invoice.create({ data: {
    restaurantId: restaurant.id, ...invoicePeriodFromDueDate(openedAt), monthlyFee: request.monthlyFee,
    systemFees: 0, total: request.monthlyFee, status: 'PAGO', paidAt: request.paidAt,
    dueDate: request.paidAt, paymentExternalId: request.paymentReference,
  } });
  await adminPortalAccess.recordKey(tx, restaurant, portalKeyFor(request.id), 'SUPER_ADMIN', context);
  return restaurant.id;
}

export async function listRestaurantSignups(query: unknown) {
  const { status, cursor } = parseSuperAdminPayload(queueQuery, query);
  const rows = await prisma.restaurantSignupRequest.findMany({
    where: { status }, select: publicFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(cursor && { cursor: { id: cursor }, skip: 1 }), take: 31,
  });
  const requests = rows.slice(0, 30);
  return { requests, nextCursor: rows.length > requests.length ? requests.at(-1)!.id : null };
}

export async function reviewRestaurantSignup(idInput: unknown, input: unknown, context: AuditContext) {
  const id = parseSuperAdminPayload(z.uuid(), idInput);
  const review = parseSuperAdminPayload(decision, input);
  let verifiedReference: string | undefined;
  if (review.decision === 'APPROVED') {
    const pending = await prisma.restaurantSignupRequest.findFirst({
      where: { id, status: 'PENDING' }, select: { id: true, paidAt: true, paymentReference: true, monthlyFee: true },
    });
    if (pending?.paidAt && pending.paymentReference) {
      const payment = await signupGateway.get(pending.paymentReference);
      if (!matchesSignupPayment(payment, pending.paymentReference, pending) || payment.status !== 'approved' ||
          Number(payment.transaction_amount_refunded ?? 0) !== 0) throw conflict('O pagamento não está confirmado integralmente.');
      verifiedReference = pending.paymentReference;
    }
  }
  return prisma.$transaction(async (tx) => {
    const actor = await requireSuperAdminActor(superAdminRepository, context, tx);
    await tx.$queryRaw`SELECT id FROM "RestaurantSignupRequest" WHERE id = ${id}::uuid FOR UPDATE`;
    const request = await tx.restaurantSignupRequest.findUnique({ where: { id } });
    if (!request) throw notFound('Solicitação não encontrada.');
    if (request.status === review.decision) return { id, status: request.status };
    if (request.status !== 'PENDING' || !request.paidAt || !request.paymentReference) {
      throw conflict('Somente solicitações enviadas com pagamento confirmado podem ser avaliadas.');
    }
    const now = new Date();
    const approved = review.decision === 'APPROVED';
    if (approved && request.paymentReference !== verifiedReference) throw conflict('Confira o pagamento e tente novamente.');
    const restaurantId = approved ? await openPaidRestaurant(tx, request, context, now) : null;
    await tx.trialSignupMenuAsset.deleteMany({ where: { requestId: id } });
    await tx.restaurantSignupRequest.update({ where: { id }, data: {
      status: review.decision, decidedAt: now, decidedById: actor.id, restaurantId,
      passwordHash: null, menuItems: Prisma.DbNull,
      ...(review.decision === 'REJECTED' && { rejectionReason: review.reason, refundStatus: 'PENDING', refundNextAttemptAt: now }),
    } });
    await tx.auditLog.create({ data: {
      userId: actor.id, userName: actor.name, userRole: 'SUPER_ADMIN', restaurantId, restaurantName: request.restaurantName,
      action: 'RESTAURANT_SIGNUP_' + review.decision, resource: 'RestaurantSignupRequest:' + id,
      ipAddress: context.ipAddress, requestId: context.requestId, userAgent: context.userAgent,
      metadata: { plan: request.plan, monthlyFee: request.monthlyFee.toString() },
    } });
    return { id, status: review.decision };
  });
}

export async function retryRestaurantSignupRefund(idInput: unknown, context: AuditContext) {
  const id = parseSuperAdminPayload(z.uuid(), idInput);
  return prisma.$transaction(async (tx) => {
    await requireSuperAdminActor(superAdminRepository, context, tx);
    await tx.restaurantSignupRequest.updateMany({
      where: { id, status: 'REJECTED', refundStatus: 'FAILED' },
      data: { refundStatus: 'PENDING', refundNextAttemptAt: new Date() },
    });
    const result = await tx.restaurantSignupRequest.findUnique({ where: { id }, select: { id: true, status: true, refundStatus: true } });
    if (!result) throw notFound('Solicitação não encontrada.');
    if (result.status !== 'REJECTED') throw conflict('A solicitação precisa ter sido recusada.');
    return result;
  });
}
