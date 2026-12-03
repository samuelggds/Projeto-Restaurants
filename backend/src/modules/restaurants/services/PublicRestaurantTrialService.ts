import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createSmtpTransporter } from '../../../services/smtpTransport.js';
import { strongPasswordSchema } from '../../../validators/PasswordValidator.js';
import { normalizedBrazilPhoneSchema } from '../../../validators/PhoneValidator.js';
import { createRestaurantSchema, restaurantCategorySchema } from '../../../validators/RestaurantValidator.js';
import { AVAILABLE_PLAN_TYPES } from '../../billing/config/planConfig.js';
import { storeSignupRequest } from './storeSignupRequest.js';
import { ensureDraftOwnerAvailable } from './PublicTrialMenuService.js';
import { codeFor, expiresInMinutes, issueChallenge, issueMenuSession, menuTokenSchema,
  trialChallengeSchema, trialVerificationSchema, TrialSignupError, verifiedChallengeId, verifyMenuSession } from './trialSignupCredentials.js';
import { reviewedTrialItemsSchema } from './trialSignupMenuStore.js';
import { signupStorefrontSchema } from './trialSignupStorefront.js';

const activationFields = {
  restaurantName: createRestaurantSchema.shape.restaurant.shape.name,
  ownerName: createRestaurantSchema.shape.admin.shape.name,
  password: strongPasswordSchema,
  whatsapp: z.string().max(30).pipe(normalizedBrazilPhoneSchema),
  whatsappNotifications: z.boolean().optional(),
  category: restaurantCategorySchema,
  plan: z.enum(AVAILABLE_PLAN_TYPES),
  quotedMonthlyFee: z.number().nonnegative(),
  // Older clients can replay an existing registration without a trial quote.
  // The registration service requires a matching positive quote for every new request.
  quotedTrialDays: z.number().int().min(1).max(90).optional(),
};
export const trialActivationSchema = z.union([
  trialVerificationSchema.extend(activationFields),
  trialChallengeSchema.extend({ ...activationFields, menuToken: menuTokenSchema,
    menuItems: reviewedTrialItemsSchema.optional(), storefront: signupStorefrontSchema.optional() }),
]);

function verifiedRegistration(data: z.infer<typeof trialActivationSchema>) {
  if ('menuToken' in data) {
    const { id, expiresAt } = verifyMenuSession(data.menuToken, data.email);
    return { id, menuToken: data.menuToken, expiresAt };
  }
  const id = verifiedChallengeId(data.email, data.challenge, data.code);
  return { id, ...issueMenuSession(data.email, id) };
}

export class PublicRestaurantTrialService {
  async requestCode(email: string) {
    const mailer = createSmtpTransporter();
    if (!mailer) throw new TrialSignupError(503, 'O envio de códigos está indisponível. Tente novamente em instantes.');
    const id = randomUUID();
    const challenge = issueChallenge(email, id);
    try {
      await mailer.sendMail({
        from: process.env.ALERT_EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject: 'Seu código de verificação na GastroNexa',
        text: `Seu código de verificação é ${codeFor(id)}. Ele vale por ${expiresInMinutes} minutos. Se você não pediu este código, ignore esta mensagem.`,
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

  async register(data: z.infer<typeof trialActivationSchema>) {
    const { id, ...session } = verifiedRegistration(data);
    const { request, created } = await storeSignupRequest(id, data);
    return { created, result: {
      requestId: request.id, status: request.status, plan: request.plan, monthlyFee: Number(request.monthlyFee),
      trialDays: request.trialDays, ...session,
    } };
  }
}

export default new PublicRestaurantTrialService();
