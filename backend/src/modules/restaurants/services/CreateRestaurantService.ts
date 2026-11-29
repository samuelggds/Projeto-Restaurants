import restaurantRepository from '../repositories/RestaurantRepository.js';
import bcrypt from 'bcrypt';
import userRepository from '../../auth/repositories/UserRepository.js';
import subscriptionRepository from '../../subscription/repositories/SubscriptionRepository.js';
import { PlanType, SubscriptionStatus, UserRole } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import prisma from '../../../config/prisma.js';
import { createRestaurantSchema } from '../../../validators/RestaurantValidator.js';
import { z } from 'zod';
import { collectStrongPasswordErrors } from '../../auth/security/passwordPolicy.js';
import platformPlanCatalogService from '../../billing/services/PlatformPlanCatalogService.js';
import { addBusinessDays, addDays } from '../../billing/utils/dateUtils.js';
import { isAvailablePlan } from '../../billing/config/planConfig.js';
import adminPortalAccessService from '../../adminPortal/services/AdminPortalAccessService.js';
import { seedRestaurantTrialMenu } from './seedRestaurantTrialMenu.js';
import { saveReviewedTrialMenu, type ReviewedTrialMenu } from './trialSignupMenuStore.js';
import { ensureTrialSignupAvailable } from './trialSignupPolicy.js';

type CreateRestaurantPayload = z.infer<typeof createRestaurantSchema>;

export type CreateRestaurantAuditActor = {
  userId: number;
  ipAddress?: string | null;
  requestId?: string | null;
  userAgent?: string | null;
};

type CreateRestaurantCommand = CreateRestaurantPayload & {
  actor?: CreateRestaurantAuditActor;
};

type VerifiedOwnerTrial = {
  portalKey: string;
  quotedMonthlyFee: number;
  quotedTrialDays: number;
  menu?: ReviewedTrialMenu;
};

export class TrialPlanChangedError extends Error {}

function requireDefined<T>(value: T | null | undefined, message: string): NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error(message);
  }

  return value as NonNullable<T>;
}

function isValidAuditActor(
  actor: CreateRestaurantAuditActor | undefined,
): actor is CreateRestaurantAuditActor {
  return Boolean(actor && Number.isSafeInteger(actor.userId) && actor.userId > 0);
}

function validateTemporaryAdministratorPassword(password: string) {
  const errors = collectStrongPasswordErrors(password);
  if (errors.length > 0) {
    throw new Error(`A senha temporária ${errors.join('; ')}.`);
  }
}

async function persistRestaurantCategory(
  tx: Prisma.TransactionClient,
  restaurantId: number,
  category: string,
) {
  const executeRawUnsafe = (tx as Prisma.TransactionClient & {
    $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<number>;
  }).$executeRawUnsafe;

  if (typeof executeRawUnsafe !== 'function') return;

  await executeRawUnsafe.call(
    tx,
    'UPDATE "Restaurant" SET "category" = $1 WHERE "id" = $2',
    category,
    restaurantId,
  );
}

export class CreateRestaurantService {
  async execute(command: CreateRestaurantCommand) {
    return this.provision(command);
  }

  async createVerifiedOwnerTrial(payload: CreateRestaurantPayload, trial: VerifiedOwnerTrial) {
    return this.provision(payload, trial);
  }

  private async provision({ restaurant, admin, plan, actor }: CreateRestaurantCommand, trial?: VerifiedOwnerTrial) {
    const parsedPayloadResult = createRestaurantSchema.safeParse({
      restaurant,
      admin,
      plan,
    });

    if (!parsedPayloadResult.success) {
      const firstIssue = parsedPayloadResult.error.issues[0];
      throw new Error(firstIssue?.message || 'Dados inválidos para cadastro.');
    }

    const parsedPayload = parsedPayloadResult.data;
    const parsedRestaurant = parsedPayload.restaurant;
    const parsedAdmin = parsedPayload.admin;

    validateTemporaryAdministratorPassword(parsedAdmin.password);

    const restaurantExists = await restaurantRepository.findByEmail(parsedRestaurant.email);
    if (restaurantExists) throw new Error('Já existe um restaurante com esse e-mail.');

    const slugExists = await restaurantRepository.findBySlug(parsedRestaurant.slug);
    if (slugExists) throw new Error('Esse slug já existe. Escolha outro.');

    const userExists = await userRepository.findByEmail(parsedAdmin.email);
    if (userExists) throw new Error('Já existe um admin com esse e-mail.');

    const passwordHash = await bcrypt.hash(parsedAdmin.password, 12);

    return prisma.$transaction(async (tx) => {
      if (trial) await ensureTrialSignupAvailable(tx);
      const selectedPlan = await platformPlanCatalogService.getByCode(
        parsedPayload.plan as PlanType,
        { activeOnly: true, db: tx },
      );
      if (trial && (!isAvailablePlan(selectedPlan.plan) || selectedPlan.trialDays < 1 ||
          selectedPlan.monthlyFee !== trial.quotedMonthlyFee || selectedPlan.trialDays !== trial.quotedTrialDays)) {
        throw new TrialPlanChangedError('O plano mudou. Confira as condições atualizadas antes de ativar.');
      }
      const requiredName = requireDefined(parsedRestaurant.name, 'Nome do restaurante é obrigatório.');
      const requiredSlug = requireDefined(parsedRestaurant.slug, 'Slug do restaurante é obrigatório.');
      const requiredEmail = requireDefined(parsedRestaurant.email, 'Email do restaurante é obrigatório.');
      const { category, ...restaurantFields } = parsedRestaurant;

      const restaurantCreateData: Prisma.RestaurantUncheckedCreateInput = {
        ...restaurantFields,
        name: requiredName,
        slug: requiredSlug,
        email: requiredEmail,
      };

      const createdRestaurant = await restaurantRepository.create(restaurantCreateData, tx);
      await persistRestaurantCategory(tx, createdRestaurant.id, category);

      const createdAdmin = await userRepository.create(
        {
          name: parsedAdmin.name,
          email: parsedAdmin.email,
          password: passwordHash,
          role: UserRole.ADMIN,
          active: true,
          mustChangePassword: !trial,
          ...(trial ? { emailVerifiedAt: new Date(), emailVerificationRequired: true } : {}),
          mfaEnabled: false,
          restaurantId: createdRestaurant.id,
        },
        tx,
      );

      const today = new Date();
      const trialEndsAt = trial
        ? addBusinessDays(today, selectedPlan.trialDays, 'America/Sao_Paulo')
        : addDays(today, selectedPlan.trialDays);

      await subscriptionRepository.create(
        {
          restaurantId: createdRestaurant.id,
          plan: parsedPayload.plan as PlanType,
          status: SubscriptionStatus.TESTE,
          trialEndsAt,
          currentPeriodStart: today,
          currentPeriodEnd: trialEndsAt,
        },
        tx,
      );

      if (trial) {
        await tx.restaurantSettings.create({
          data: { restaurantId: createdRestaurant.id, isOpenForOrders: false },
        });
        if (trial.menu) await saveReviewedTrialMenu(tx, createdRestaurant.id, trial.menu);
        else await seedRestaurantTrialMenu(tx, createdRestaurant.id, category);
        await adminPortalAccessService.recordKey(tx, createdRestaurant, trial.portalKey, 'ADMIN', {
          actorUserId: createdAdmin.id,
        });
      }

      if (isValidAuditActor(actor)) {
        const persistedActor = await tx.user.findUnique({
          where: { id: actor.userId },
          select: { id: true, name: true, role: true },
        });

        if (persistedActor) {
          // Only a verified platform operator may provision the first-access window.
          // The window is a one-time onboarding privilege, not a tenant ADMIN session.
          if (persistedActor.role === 'SUPER_ADMIN') {
            await tx.restaurantImplementation.create({
              data: {
                restaurantId: createdRestaurant.id,
                status: 'AGUARDANDO_MATERIAL',
                productLimit: parsedPayload.plan === PlanType.BASICO ? 50 : null,
                initialSetupExpiresAt: new Date(today.getTime() + 7 * 86_400_000),
              },
            });
          }
          await tx.auditLog.create({
            data: {
              userId: persistedActor.id,
              userName: persistedActor.name,
              userRole: persistedActor.role,
              restaurantId: createdRestaurant.id,
              restaurantName: createdRestaurant.name,
              action: 'RESTAURANT_CREATED',
              resource: `Restaurant:${createdRestaurant.id}`,
              ipAddress: actor.ipAddress ?? null,
              requestId: actor.requestId ?? null,
              userAgent: actor.userAgent ?? null,
              metadata: {
                plan: selectedPlan.plan,
                category,
                trialDays: selectedPlan.trialDays,
                adminUserId: createdAdmin.id,
              },
            },
          });
        }
      }

      return {
        restaurant: { ...createdRestaurant, category },
        trialEndsAt,
        admin: {
          id: createdAdmin.id,
          name: createdAdmin.name,
          email: createdAdmin.email,
        },
      };
    });
  }
}

export default new CreateRestaurantService();
