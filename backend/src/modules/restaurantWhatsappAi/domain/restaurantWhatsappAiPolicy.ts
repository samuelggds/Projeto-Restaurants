import { z } from 'zod';
import {
  hasCommercialWhatsappPersonalData,
  isCommercialWhatsappPromptOverride,
  isRestrictedCommercialDisclosureRequest,
} from '../../salesLeads/domain/commercialWhatsappDisclosurePolicy.js';

// Deliberately independent from the ADMIN wallet and the commercial agent.
export const RESTAURANT_WHATSAPP_AI_MODEL = 'gpt-6-luna';
export const MAX_CATALOG_ITEMS = 30;
export const MAX_CUSTOMER_TEXT_BYTES = 900;
export const MAX_MODEL_INPUT_TOKENS = 6_000;
export const MAX_MODEL_COMPLETION_TOKENS = 400;

export function isRestaurantWhatsappAiPilotEnabled(
  restaurantId: number,
  env: Partial<Pick<NodeJS.ProcessEnv, 'RESTAURANT_WHATSAPP_AI_ENABLED' | 'RESTAURANT_WHATSAPP_AI_PILOT_IDS'>> = process.env,
) {
  if (!Number.isSafeInteger(restaurantId) || restaurantId <= 0 ||
      env.RESTAURANT_WHATSAPP_AI_ENABLED !== 'true') return false;
  const ids = String(env.RESTAURANT_WHATSAPP_AI_PILOT_IDS || '').split(',');
  if (ids.some((id) => !/^[1-9][0-9]*$/u.test(id.trim()))) return false;
  return ids.some((id) => id.trim() === String(restaurantId));
}

// USD micro-units, rounded up. Standard uncached Luna pricing:
// 0.10 USD / 1M input tokens; 0.50 USD / 1M output tokens.
// Estimates are NOT a durable reservation or an invoice.
export function estimateRestaurantWhatsappTextMicros(inputTokens: number, outputTokens: number) {
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
      inputTokens > MAX_MODEL_INPUT_TOKENS ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 0 ||
      outputTokens > MAX_MODEL_COMPLETION_TOKENS) return null;
  return Math.ceil((inputTokens + outputTokens * 5) / 10);
}

export function safeRestaurantWhatsappMenuName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const hasControlCharacter = Array.from(text).some((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (!text || text.length > 100 || hasControlCharacter ||
      /https?:\/\/|www\.|(?:sk-|APP_USR-|gh[pousr]_)/iu.test(text) ||
      hasCommercialWhatsappPersonalData(text) ||
      isRestrictedCommercialDisclosureRequest(text) ||
      isCommercialWhatsappPromptOverride(text)) return null;
  return text;
}

export function classifyRestaurantWhatsappText(value: unknown) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > MAX_CUSTOMER_TEXT_BYTES) return 'HANDOFF';
  const text = value.trim();
  if (!text || hasCommercialWhatsappPersonalData(text) ||
      isCommercialWhatsappPromptOverride(text) ||
      isRestrictedCommercialDisclosureRequest(text) ||
      /https?:\/\/|www\.|(?:sk-|APP_USR-|gh[pousr]_)/iu.test(text)) return 'HANDOFF';
  const simple = text.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().replace(/[!.?]+$/u, '');
  if (/^(oi|ola|bom dia|boa tarde|boa noite)$/u.test(simple)) return 'GREETING';
  if (/^(cardapio|menu|ver cardapio)$/u.test(simple)) return 'MENU';
  if (/^(atendente|humano|falar com atendente)$/u.test(simple)) return 'HANDOFF';
  return 'INTERPRET';
}

const selectionSchema = z.object({
  kind: z.literal('QUOTE_PICKUP'),
  items: z.array(z.object({
    ref: z.number().int().min(1).max(MAX_CATALOG_ITEMS),
    quantity: z.number().int().min(1).max(10),
  }).strict()).min(1).max(10),
}).strict();

export function parseRestaurantWhatsappAiSelection(raw: unknown, allowedRefs: ReadonlySet<number>) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > 2_000) return null;
  try {
    const parsed = selectionSchema.safeParse(JSON.parse(raw) as unknown);
    if (!parsed.success) return null;
    const refs = new Set<number>();
    let totalQuantity = 0;
    for (const item of parsed.data.items) {
      if (!allowedRefs.has(item.ref) || refs.has(item.ref)) return null;
      refs.add(item.ref);
      totalQuantity += item.quantity;
    }
    return totalQuantity <= 20 ? parsed.data.items : null;
  } catch {
    return null;
  }
}
