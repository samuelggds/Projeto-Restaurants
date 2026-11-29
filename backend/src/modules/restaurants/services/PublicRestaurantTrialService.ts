import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import { createSmtpTransporter } from '../../../services/smtpTransport.js';
import { strongPasswordSchema } from '../../../validators/PasswordValidator.js';
import { normalizedBrazilPhoneSchema } from '../../../validators/PhoneValidator.js';
import { createRestaurantSchema, restaurantCategorySchema } from '../../../validators/RestaurantValidator.js';
import adminPortalAccessService from '../../adminPortal/services/AdminPortalAccessService.js';
import { AVAILABLE_PLAN_TYPES } from '../../billing/config/planConfig.js';
import createRestaurantService, { TrialPlanChangedError } from './CreateRestaurantService.js';
import { ensureTrialSignupAvailable } from './trialSignupPolicy.js';
import { ensureDraftOwnerAvailable } from './PublicTrialMenuService.js';
import { codeFor, expiresInMinutes, issueChallenge, issueMenuSession, menuOwnerKey, menuTokenSchema,
  portalKeyFor, trialChallengeSchema, trialVerificationSchema, TrialSignupError, verifiedChallengeId, verifyMenuSession } from './trialSignupCredentials.js';
import { reviewedTrialItemsSchema } from './trialSignupMenuStore.js';

const activationFields = {
  restaurantName: createRestaurantSchema.shape.restaurant.shape.name,
  ownerName: createRestaurantSchema.shape.admin.shape.name,
  password: strongPasswordSchema,
  whatsapp: z.string().max(30).pipe(normalizedBrazilPhoneSchema),
  category: restaurantCategorySchema,
  plan: z.enum(AVAILABLE_PLAN_TYPES),
  quotedMonthlyFee: z.number().nonnegative(),
  quotedTrialDays: z.number().int().min(1).max(90),
};
export const trialActivationSchema = z.union([
  trialVerificationSchema.extend(activationFields),
  trialChallengeSchema.extend({ ...activationFields, menuToken: menuTokenSchema, menuItems: reviewedTrialItemsSchema.optional() }),
]);

function activationResult(slug: string, key: string, trialEndsAt: Date) {
  return { adminPath: `/${slug}/admin/${key}`, menuPath: `/${slug}`, trialEndsAt: trialEndsAt.toISOString() };
}

async function previousActivation(email: string, key: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { email },
    select: { id: true, slug: true, subscription: { select: { trialEndsAt: true } } },
  });
  if (!restaurant) return null;
  if (restaurant.subscription?.trialEndsAt && await adminPortalAccessService.matchesCurrentKey(restaurant.id, key)) {
    return activationResult(restaurant.slug, key, restaurant.subscription.trialEndsAt);
  }
  throw new TrialSignupError(409, 'Este e-mail já está cadastrado. Acesse sua conta pelo link privado do restaurante.');
}

export class PublicRestaurantTrialService {
  async requestCode(email: string) {
    await ensureTrialSignupAvailable();
    const mailer = createSmtpTransporter();
    if (!mailer) throw new TrialSignupError(503, 'O envio de códigos está indisponível. Tente novamente em instantes.');
    const id = randomUUID();
    const challenge = issueChallenge(email, id);
    try {
      await mailer.sendMail({
        from: process.env.ALERT_EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject: 'Seu código para ativar o restaurante na GastroNexa',
        text: `Seu código de ativação é ${codeFor(id)}. Ele vale por ${expiresInMinutes} minutos. Se você não iniciou o cadastro, ignore esta mensagem.`,
      });
    } catch {
      throw new TrialSignupError(503, 'Não conseguimos enviar o código agora. Tente novamente.');
    }
    return { challenge, expiresInMinutes };
  }

  async openMenu(data: z.infer<typeof trialVerificationSchema>) {
    const id = verifiedChallengeId(data.email, data.challenge, data.code);
    await ensureDraftOwnerAvailable(data.email);
    return issueMenuSession(data.email, id);
  }

  async activate(data: z.infer<typeof trialActivationSchema>) {
    const id = 'menuToken' in data ? verifyMenuSession(data.menuToken, data.email).id : verifiedChallengeId(data.email, data.challenge, data.code);
    // This owner's verified challenge can recover its own committed response after a network failure.
    const key = portalKeyFor(id);
    const previous = await previousActivation(data.email, key);
    if (previous) return { result: previous, created: false };

    const stem = data.restaurantName.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-').slice(0, 48).replace(/^-+|-+$/gu, '') || 'restaurante';
    const slug = `${stem}-${id.slice(0, 8)}`;
    try {
      const account = await createRestaurantService.createVerifiedOwnerTrial({
        restaurant: {
          name: data.restaurantName, slug, email: data.email, category: data.category, whatsapp: data.whatsapp,
        },
        admin: { name: data.ownerName, email: data.email, password: data.password },
        plan: data.plan,
      }, { portalKey: key, quotedMonthlyFee: data.quotedMonthlyFee, quotedTrialDays: data.quotedTrialDays,
        menu: 'menuItems' in data && data.menuItems ? { ownerKey: menuOwnerKey(data.email), items: data.menuItems } : undefined });
      return { created: true, result: activationResult(slug, key, account.trialEndsAt) };
    } catch (error) {
      const duplicate = (error instanceof Error && (error.message.startsWith('Já existe') || error.message === 'Esse slug já existe. Escolha outro.')) ||
        (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002');
      if (duplicate) {
        const committed = await previousActivation(data.email, key);
        if (committed) return { created: false, result: committed };
        throw new TrialSignupError(409, 'O cadastro já está em uso. Verifique o e-mail informado.');
      }
      if (error instanceof TrialPlanChangedError ||
        (error instanceof Error && error.message === 'Plano inválido ou indisponível para novas assinaturas.')) {
        throw new TrialSignupError(409, 'O plano mudou. Confira as condições atualizadas antes de ativar.', 'TRIAL_PLAN_CHANGED');
      }
      throw error;
    }
  }
}

export default new PublicRestaurantTrialService();
