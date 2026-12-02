import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { distributedRateLimitOptions } from '../../../middlewares/security/PostgresRateLimitStore.js';
import publicRestaurantTrialService, { trialActivationSchema } from '../services/PublicRestaurantTrialService.js';
import { trialChallengeSchema, trialVerificationSchema, TrialSignupError } from '../services/trialSignupCredentials.js';
import { generateTrialMenuImage, previewTrialMenu, trialGenerateSchema, trialPreviewSchema, trialUploadSchema, uploadTrialMenuPhoto } from '../services/PublicTrialMenuService.js';
import { TrialMenuMediaError } from '../services/trialMenuMedia.js';
import { MAX_SIGNUP_MENU_ITEMS } from '../services/trialSignupMenuStore.js';
import { signupStatus, verifiedSignupEmail } from '../services/signupStatus.js';
import { reconcileSignupPayment, submitExistingSignup } from '../services/signupPaymentService.js';
import { authenticateMercadoPagoWebhook } from '../../payments/providers/mercadoPagoWebhookSignature.js';

const router = Router();
const limiterOptions = {
  windowMs: 15 * 60_000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.' },
} as const;

function perEmailLimit(prefix: string, limit: number, skipSuccessfulRequests = false) {
  return rateLimit({
    ...distributedRateLimitOptions(prefix),
    ...limiterOptions,
    limit,
    skipSuccessfulRequests,
    keyGenerator: (req) => typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase().slice(0, 254) : 'invalid',
  });
}

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const accessLimit = rateLimit({ ...distributedRateLimitOptions('restaurant-trials-ip'), ...limiterOptions, limit: 20 });
const mediaLimit = rateLimit({ ...distributedRateLimitOptions('restaurant-trial-media-ip'), ...limiterOptions, limit: MAX_SIGNUP_MENU_ITEMS + 6 });
const uploadLimit = rateLimit({ ...distributedRateLimitOptions('restaurant-trial-upload-ip'), ...limiterOptions, limit: MAX_SIGNUP_MENU_ITEMS * 2 });
const verifyLimit = perEmailLimit('restaurant-trial-email-attempts', 8, true);

router.post('/status', accessLimit, verifyLimit, async (req, res) => res.json(await signupStatus(verifiedSignupEmail(req.body))));
router.post('/checkout', accessLimit, (_req, res) => res.status(410).json({
  error: 'O cadastro agora oferece teste grátis. Atualize a página para solicitá-lo sem pagamento.',
}));
router.post('/submit', accessLimit, verifyLimit, async (req, res) => res.json(await submitExistingSignup(verifiedSignupEmail(req.body))));
router.post('/payment-webhook', async (req, res) => {
  const id = authenticateMercadoPagoWebhook(req, res);
  if (!id) return;
  if (req.body?.type === 'payment' || req.query.type === 'payment') await reconcileSignupPayment(id);
  res.sendStatus(200);
});

router.get('/availability', accessLimit, (_req, res) => res.json({ available: true, manualApproval: true }));

router.post('/challenge', accessLimit, perEmailLimit('restaurant-trial-email-sends', 3), async (req, res, next) => {
  const parsed = trialChallengeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Informe um e-mail válido.' });
  try {
    return res.json(await publicRestaurantTrialService.requestCode(parsed.data.email));
  } catch (error) {
    return next(error);
  }
});

router.post('/menu-session', accessLimit, verifyLimit, async (req, res) => {
  const parsed = trialVerificationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Confira o e-mail e o código de verificação.' });
  return res.json(await publicRestaurantTrialService.openMenu(parsed.data));
});

router.post('/menu-preview', mediaLimit, async (req, res) => {
  const parsed = trialPreviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Confira a foto e a sessão do cadastro.' });
  return res.json(await previewTrialMenu(parsed.data));
});

router.post('/menu-image', mediaLimit, async (req, res) => {
  const parsed = trialGenerateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Confira o nome e a descrição do produto.' });
  return res.json(await generateTrialMenuImage(parsed.data));
});

router.post('/menu/upload-photo', uploadLimit, async (req, res) => {
  const parsed = trialUploadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Confira a foto do produto e a sessão do cadastro.' });
  return res.json(await uploadTrialMenuPhoto(parsed.data));
});

router.post(['/requests', '/activate'], accessLimit, verifyLimit, async (req, res, next) => {
  const parsed = trialActivationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  try {
    const { result, created } = await publicRestaurantTrialService.register(parsed.data);
    return res.status(created ? 201 : 200).json(result);
  } catch (error) {
    return next(error);
  }
});

router.use(((error, _req, res, next) => {
  if (error instanceof TrialSignupError) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error instanceof TrialMenuMediaError) return res.status(error.status).json({ error: error.message });
  return next(error);
}) satisfies import('express').ErrorRequestHandler);

export default router;
