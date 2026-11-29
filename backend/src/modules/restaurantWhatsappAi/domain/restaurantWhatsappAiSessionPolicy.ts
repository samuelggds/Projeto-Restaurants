import { createHmac } from 'node:crypto';

export const CONVERSATION_IDLE_MINUTES = 30;
const MAX_EVENT_AGE_SECONDS = 15 * 60;
const MAX_FUTURE_SECONDS = 60;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};

export type ConversationPhase = 'AWAITING_ORDER' | 'AWAITING_DETAILS' | 'HUMAN_HANDOFF';
export function isConversationPhase(value: unknown): value is ConversationPhase {
  return value === 'AWAITING_ORDER' || value === 'AWAITING_DETAILS' || value === 'HUMAN_HANDOFF';
}

/** Only direct Brazilian customer message envelopes, after authenticating
 * the actual Evolution instance. No aliases, groups or fallback sender fields.
 */
export function parseRestaurantWhatsappAiInbound(body: unknown, instance: string, nowSeconds: number) {
  const root = record(body);
  const data = record(root.data);
  const key = record(data.key);
  if (typeof root.event !== 'string' || root.event.length > 32 ||
      root.event.toLowerCase().replace(/_/gu, '.') !== 'messages.upsert') return null;
  if ((root.instance !== undefined && root.instance !== instance) ||
      (root.instanceName !== undefined && root.instanceName !== instance) ||
      key.fromMe !== false || root.fromMe === true || data.fromMe === true) return null;
  const jid = key.remoteJid;
  if (typeof jid !== 'string' || !/^55[1-9]\d{9,10}@s\.whatsapp\.net$/u.test(jid) ||
      (data.remoteJid !== undefined && data.remoteJid !== jid) ||
      (root.remoteJid !== undefined && root.remoteJid !== jid)) return null;
  const messageId = key.id;
  if (typeof messageId !== 'string' || !/^[a-zA-Z0-9_-]{1,191}$/u.test(messageId)) return null;
  const rawTimestamp = data.messageTimestamp;
  if (typeof rawTimestamp !== 'number' &&
      (typeof rawTimestamp !== 'string' || !/^[0-9]{10}$/u.test(rawTimestamp))) return null;
  const timestamp = Number(rawTimestamp);
  if (!Number.isSafeInteger(nowSeconds) || !Number.isSafeInteger(timestamp) ||
      timestamp <= 0 || timestamp < nowSeconds - MAX_EVENT_AGE_SECONDS ||
      timestamp > nowSeconds + MAX_FUTURE_SECONDS) return null;
  const message = record(data.message);
  const plainText = typeof message.conversation === 'string' && message.conversation.trim().length > 0;
  const extended = record(message.extendedTextMessage);
  const extendedText = typeof extended.text === 'string' && extended.text.trim().length > 0;
  const audio = Object.keys(record(message.audioMessage)).length > 0;
  if (Number(plainText) + Number(extendedText) + Number(audio) !== 1) return null;
  // Capture only the selected message text in memory; never persist or log it.
  const text = audio ? null : plainText ? String(message.conversation) : String(extended.text);
  return { jid, messageId, timestamp, kind: audio ? 'AUDIO' as const : 'TEXT' as const, text };
}

export function deriveRestaurantWhatsappAiKeys(input: {
  restaurantId: number; instance: string; webhookToken: string; jid: string; messageId: string;
}, secret = process.env.RESTAURANT_WHATSAPP_AI_IDENTITY_KEY) {
  // Separate random 32-byte key; no unkeyed phone hashes.
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/iu.test(secret) ||
      !Number.isSafeInteger(input.restaurantId) || input.restaurantId <= 0) return null;
  const hmac = (parts: unknown[]) => createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(JSON.stringify(parts)).digest('hex');
  const connection = hmac(['connection-v1', input.restaurantId, input.instance, input.webhookToken]);
  return {
    conversationKey: hmac(['conversation-v1', input.restaurantId, connection, input.jid]),
    // A changed recipient cannot create a second claim for the same provider ID.
    eventKey: hmac(['inbound-v1', input.restaurantId, connection, input.messageId]),
  };
}

function micros(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,11}$/u.test(value)) return null;
  return BigInt(value);
}

export function restaurantWhatsappAiBudgetLimits(env: NodeJS.ProcessEnv = process.env) {
  const tenant = micros(env.RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS);
  const platform = micros(env.RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS);
  return tenant !== null && platform !== null && tenant <= platform ? { tenant, platform } : null;
}
