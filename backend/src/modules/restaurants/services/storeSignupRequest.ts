import bcrypt from 'bcrypt';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import prisma from '../../../config/prisma.js';
import type { trialActivationSchema } from './PublicRestaurantTrialService.js';
import { ensureDraftOwnerAvailable } from './PublicTrialMenuService.js';
import { menuOwnerKey, TrialSignupError } from './trialSignupCredentials.js';
import { retainRequestedMenuImages } from './trialSignupMenuStore.js';
import { storefrontImageIds } from './trialSignupStorefront.js';
import { PLAN_CONFIG } from '../../billing/config/planConfig.js';

const receipt = { id: true, status: true, plan: true, monthlyFee: true, trialDays: true } as const;

async function openRequest(db: Prisma.TransactionClient, email: string, challengeId: string) {
  const row = await db.restaurantSignupRequest.findFirst({
    where: { email, OR: [{ id: challengeId }, { status: { in: ['AWAITING_PAYMENT', 'PAID', 'PENDING'] } }] },
    select: receipt,
    orderBy: { createdAt: 'desc' },
  });
  if (row?.status === 'REJECTED' || row?.status === 'APPROVED') {
    throw new TrialSignupError(409, 'Esta solicitação já foi analisada. Consulte o acompanhamento pelo seu e-mail.');
  }
  return row;
}

export async function storeSignupRequest(challengeId: string, data: z.infer<typeof trialActivationSchema>) {
  const previous = await openRequest(prisma, data.email, challengeId);
  if (previous) return { request: previous, created: false };
  const passwordHash = await bcrypt.hash(data.password, 12);
  const menuItems = 'menuItems' in data ? data.menuItems : undefined;
  const storefront = 'storefront' in data ? data.storefront : undefined;
  return prisma.$transaction(async (tx) => {
    // Separate challenges verified for the same email share one registration.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'signup:' + data.email}, 0))`;
    const existing = await openRequest(tx, data.email, challengeId);
    if (existing) return { request: existing, created: false };
    await ensureDraftOwnerAvailable(data.email, tx);
    const plan = await tx.platformPlan.findUnique({
      where: { code: data.plan }, select: { active: true, monthlyFee: true },
    });
    const trialDays = PLAN_CONFIG[data.plan].trialDays;
    if (!plan?.active || Number(plan.monthlyFee) !== data.quotedMonthlyFee || trialDays < 1 || trialDays !== data.quotedTrialDays) {
      throw new TrialSignupError(409, 'O plano mudou. Confira as condições atuais antes de continuar.', 'TRIAL_PLAN_CHANGED');
    }
    const request = await tx.restaurantSignupRequest.create({
      data: {
        id: challengeId, email: data.email, passwordHash, restaurantName: data.restaurantName,
        ownerName: data.ownerName, whatsapp: data.whatsapp, category: data.category, plan: data.plan,
        whatsappConsentAt: data.whatsappNotifications === true ? new Date() : null,
        monthlyFee: plan.monthlyFee, trialDays, status: 'PENDING', menuItems, storefront,
      },
      select: receipt,
    });
    await retainRequestedMenuImages(tx, request.id, { items: menuItems ?? [], ownerKey: menuOwnerKey(data.email) }, storefrontImageIds(storefront));
    return { request, created: true };
  });
}
