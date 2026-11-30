import { createHmac, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { getJwtSecret } from '../../../config/auth.js';
import { createRestaurantSchema } from '../../../validators/RestaurantValidator.js';

export class TrialSignupError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

const email = z.string().trim().max(254).pipe(createRestaurantSchema.shape.admin.shape.email);
export const trialChallengeSchema = z.strictObject({ email });
export const trialVerificationSchema = trialChallengeSchema.extend({
  challenge: z.string().min(40).max(1500),
  code: z.string().regex(/^\d{6}$/u, 'Informe o código de seis dígitos.'),
});
export const menuTokenSchema = z.string().min(40).max(1500);
const challengeAudience = 'gastronexa-restaurant-trial';
const menuAudience = 'gastronexa-restaurant-trial-menu';
export const expiresInMinutes = 15;

function secretFor(purpose: string) {
  const secret = getJwtSecret();
  if (!secret) throw new TrialSignupError(503, 'A ativação está temporariamente indisponível.');
  return createHmac('sha256', secret).update(`restaurant-trial:${purpose}`).digest();
}

export function codeFor(challengeId: string) {
  const digest = createHmac('sha256', secretFor('email-code')).update(challengeId).digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function issueChallenge(email: string, id: string) {
  return jwt.sign({}, secretFor('challenge'), {
    algorithm: 'HS256', audience: challengeAudience, subject: email, jwtid: id,
    expiresIn: expiresInMinutes * 60,
  });
}

export function verifiedChallengeId(email: string, challenge: string, code: string) {
  const secret = secretFor('challenge');
  const invalid = () => new TrialSignupError(400, 'Código inválido ou expirado. Confira o e-mail ou peça outro código.');
  let claims;
  try {
    claims = jwt.verify(challenge, secret, { audience: challengeAudience, algorithms: ['HS256'] });
  } catch {
    throw invalid();
  }
  if (typeof claims === 'string' || claims.sub !== email || !claims.jti ||
      !/^\d{6}$/u.test(code) || !timingSafeEqual(Buffer.from(code), Buffer.from(codeFor(claims.jti)))) throw invalid();
  return claims.jti;
}

export function issueMenuSession(email: string, id: string) {
  const exp = Math.floor(Date.now() / 1000) + 90 * 60;
  const menuToken = jwt.sign({ exp }, secretFor('menu-session'), {
    algorithm: 'HS256', audience: menuAudience, subject: email, jwtid: id,
  });
  return { menuToken, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyMenuSession(token: string, expectedEmail?: string) {
  const secret = secretFor('menu-session');
  const invalid = () => new TrialSignupError(401, 'Confirme seu e-mail novamente para continuar o cadastro.', 'TRIAL_MENU_SESSION_INVALID');
  let claims;
  try {
    claims = jwt.verify(token, secret, { audience: menuAudience, algorithms: ['HS256'] });
  } catch {
    throw invalid();
  }
  if (typeof claims === 'string' || !claims.sub || !claims.jti || !claims.exp || (expectedEmail && claims.sub !== expectedEmail)) throw invalid();
  return { email: claims.sub, id: claims.jti, expiresAt: new Date(claims.exp * 1000).toISOString() };
}

export function menuOwnerKey(email: string) {
  return createHmac('sha256', secretFor('menu-owner')).update(email).digest('hex');
}

export function portalKeyFor(id: string) {
  return createHmac('sha256', secretFor('owner-portal')).update(id).digest('base64url');
}
