import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveRestaurantWhatsappAiKeys, isConversationPhase,
  parseRestaurantWhatsappAiInbound, restaurantWhatsappAiBudgetLimits,
} from './restaurantWhatsappAiSessionPolicy.js';

const instance = 'gastronexa-test-1-0123456789abcdef';
const now = 1800000000;
const message = {
  event: 'messages.upsert', instance,
  data: { key: { id: 'msg-1', fromMe: false, remoteJid: '5585999991234@s.whatsapp.net' },
    messageTimestamp: now, message: { conversation: 'Quero uma pizza' } },
};

test('direct authenticated envelope only; reject other instance, groups, self and stale messages', () => {
  assert.equal(parseRestaurantWhatsappAiInbound(message, instance, now)?.kind, 'TEXT');
  assert.equal(parseRestaurantWhatsappAiInbound({ ...message, instance: 'other' }, instance, now), null);
  for (const remoteJid of ['5585999991234@g.us', 'status@broadcast', '1234@lid', '5585999991234@newsletter']) {
    assert.equal(parseRestaurantWhatsappAiInbound({
      ...message, data: { ...message.data, key: { ...message.data.key, remoteJid } },
    }, instance, now), null);
  }
  assert.equal(parseRestaurantWhatsappAiInbound({
    ...message, data: { ...message.data, key: { ...message.data.key, fromMe: true } },
  }, instance, now), null);
  assert.equal(parseRestaurantWhatsappAiInbound({
    ...message, data: { ...message.data, messageTimestamp: now - 901 },
  }, instance, now), null);
  assert.equal(parseRestaurantWhatsappAiInbound({
    ...message, data: { ...message.data, messageTimestamp: now + 61 },
  }, instance, now), null);
  assert.equal(parseRestaurantWhatsappAiInbound({
    ...message, data: { ...message.data, remoteJid: '5585888881234@s.whatsapp.net' },
  }, instance, now), null);
  assert.equal(parseRestaurantWhatsappAiInbound({
    ...message, data: { ...message.data, message: { audioMessage: { seconds: 10 } } },
  }, instance, now)?.kind, 'AUDIO');
});

test('same phone across tenants and connection rotation never reuse a conversation key', () => {
  const input = { restaurantId: 1, instance, webhookToken: 'a'.repeat(64),
    jid: '5585999991234@s.whatsapp.net', messageId: 'msg-1' };
  const secret = '12'.repeat(32);
  const a = deriveRestaurantWhatsappAiKeys(input, secret);
  assert.ok(a);
  assert.match(a.conversationKey, /^[a-f0-9]{64}$/u);
  assert.deepEqual(a, deriveRestaurantWhatsappAiKeys(input, secret));
  assert.notEqual(a.conversationKey, deriveRestaurantWhatsappAiKeys({ ...input, restaurantId: 2 }, secret)?.conversationKey);
  assert.notEqual(a.conversationKey, deriveRestaurantWhatsappAiKeys({ ...input, webhookToken: 'b'.repeat(64) }, secret)?.conversationKey);
  const changed = deriveRestaurantWhatsappAiKeys({ ...input, jid: '5585888881234@s.whatsapp.net' }, secret);
  assert.notEqual(a.conversationKey, changed?.conversationKey);
  assert.equal(a.eventKey, changed?.eventKey);
  assert.equal(deriveRestaurantWhatsappAiKeys(input, ''), null);
  assert.equal(isConversationPhase('PAID'), false);
});

test('budget is off without positive integer caps; reject invalid or larger tenant cap', () => {
  assert.equal(restaurantWhatsappAiBudgetLimits({}), null);
  const valid = { RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS: '800',
    RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS: '1600' };
  assert.deepEqual(restaurantWhatsappAiBudgetLimits(valid), { tenant: 800n, platform: 1600n });
  for (const value of ['0', '-1', '1.5', '1e9', '9999999999999', '1601']) {
    assert.equal(restaurantWhatsappAiBudgetLimits({ ...valid, RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS: value }), null);
  }
});
