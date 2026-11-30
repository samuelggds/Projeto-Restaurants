import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import adminPortalAccessService from '../../adminPortal/services/AdminPortalAccessService.js';
import {
  menuTokenSchema,
  portalKeyFor,
  trialChallengeSchema,
  TrialSignupError,
  trialVerificationSchema,
  verifiedChallengeId,
  verifyMenuSession,
} from './trialSignupCredentials.js';

const proofSchema = z.union([
  trialVerificationSchema,
  trialChallengeSchema.extend({ menuToken: menuTokenSchema }),
]);
export function verifiedSignupEmail(input: unknown) {
  const parsed = proofSchema.safeParse(input);
  if (!parsed.success)
    throw new TrialSignupError(400, 'Confirme seu e-mail para acompanhar o cadastro.');
  const proof = parsed.data;
  if ('menuToken' in proof) verifyMenuSession(proof.menuToken, proof.email);
  else verifiedChallengeId(proof.email, proof.challenge, proof.code);
  return proof.email;
}

export async function signupStatus(email: string) {
  const row = await prisma.restaurantSignupRequest.findFirst({
    where: { email },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      status: true,
      restaurantId: true,
      rejectionReason: true,
      plan: true,
      trialDays: true,
      monthlyFee: true,
      refundStatus: true,
      refundedAt: true,
      paidAt: true,
    },
  });
  if (!row)
    throw new TrialSignupError(404, 'Ainda não encontramos uma solicitação para este e-mail.');
  let adminPath: string | undefined;
  let trialEndsAt: Date | undefined;
  if (row.status === 'APPROVED' && row.restaurantId) {
    const key = portalKeyFor(row.id);
    const [restaurant] = await prisma.$queryRaw<{ slug: string; trialEndsAt: Date | null }[]>`
      SELECT r.slug, s."trialEndsAt" FROM "Restaurant" r
      LEFT JOIN "Subscription" s ON s."restaurantId" = r.id
      WHERE r.id = ${row.restaurantId} AND LOWER(r.email) = LOWER(${email})`;
    if (restaurant && (await adminPortalAccessService.matchesCurrentKey(row.restaurantId, key))) {
      adminPath = '/' + restaurant.slug + '/admin/' + key;
    }
    if (row.trialDays) trialEndsAt = restaurant?.trialEndsAt ?? undefined;
  }
  return {
    requestId: row.id,
    status: row.status,
    adminPath,
    plan: row.plan,
    trialDays: row.trialDays,
    trialEndsAt,
    monthlyFee: Number(row.monthlyFee),
    rejectionReason: row.rejectionReason,
    paidAt: row.paidAt,
    refundStatus: row.refundStatus,
    refundedAt: row.refundedAt,
  };
}
