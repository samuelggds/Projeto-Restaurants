import { parseWhatsappOrderChange } from './restaurantWhatsappAiOrderChangePolicy.js';
import { classifyRestaurantWhatsappText, isRestaurantWhatsappAiPilotEnabled, MAX_CUSTOMER_TEXT_BYTES } from './restaurantWhatsappAiPolicy.js';
import { parseFriendlyIntent, restaurantWhatsappAiFriendlyEnabled } from './restaurantWhatsappAiFriendlyPolicy.js';
import { parseCartCommand } from './restaurantWhatsappAiCartPolicy.js';
import { audioConsentCommand } from './restaurantWhatsappAiAudioPolicy.js';
import { isWhatsappPixAttempt } from './restaurantWhatsappAiPixPolicy.js';
import { isPickupCheckoutAttempt } from './restaurantWhatsappAiCheckoutPolicy.js';
import { isDeliveryQuoteAttempt, isDeliveryFinalizeAttempt } from './restaurantWhatsappAiDeliveryPolicy.js';

export function restaurantWhatsappAiTransportEnabled(restaurantId: number) {
  return process.env.RESTAURANT_WHATSAPP_AI_TRANSPORT_ENABLED === 'true' &&
    restaurantWhatsappAiFriendlyEnabled() && isRestaurantWhatsappAiPilotEnabled(restaurantId);
}

export function responseDelayMs(seconds: number, jitter = Math.random()): number {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 15) throw new Error('Invalid response delay');
  return seconds === 0 ? 0 : seconds * 1000 + Math.floor(Math.max(0, Math.min(1, jitter)) * 2000);
}

type Input = { kind: 'TEXT' | 'AUDIO'; text: string | null };

function isPrelude(item: Input) {
  if (item.kind !== 'TEXT' || !item.text) return false;
  const normalized = item.text.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().replace(/[!.?]+$/u, '');
  return classifyRestaurantWhatsappText(item.text) === 'GREETING' ||
    /^(quero fazer um pedido|gostaria de fazer um pedido|quero pedir)$/u.test(normalized);
}

function canFollowPrelude(item: Input) {
  if (item.kind !== 'TEXT' || !item.text || Buffer.byteLength(item.text, 'utf8') > MAX_CUSTOMER_TEXT_BYTES) return false;
  if (parseWhatsappOrderChange(item.text) || audioConsentCommand(item.text) || parseCartCommand(item.text) || isWhatsappPixAttempt(item.text) ||
      isPickupCheckoutAttempt(item.text) || isDeliveryQuoteAttempt(item.text) || isDeliveryFinalizeAttempt(item.text)) return false;
  const intent = parseFriendlyIntent(item.text);
  if (intent) return intent.kind === 'MENU';
  const classification = classifyRestaurantWhatsappText(item.text);
  return classification === 'MENU' || (classification === 'INTERPRET' &&
    !/\b(pix|paguei|pagamento|confirmo|confirmar|dinheiro|cart[aã]o|endere[cç]o|cpf|troco|finalizar)\b/iu.test(item.text));
}

/** Collapse only a prelude plus a safe following request. Never concatenate or
 * synthesize checkout authorization; the original last event is interpreted. */
export function groupedPreludeCount(items: readonly Input[]): number {
  if (!items.length) return 0;
  let count = 0;
  while (count < Math.min(5, items.length) && isPrelude(items[count])) count++;
  if (count === 0) return 1;
  return count < Math.min(5, items.length) && canFollowPrelude(items[count]) ? count + 1 : count;
}
