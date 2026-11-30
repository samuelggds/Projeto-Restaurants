import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WHATSAPP_AI_PREFERENCES, normalizeWhatsappAiPreferences, whatsappAiMayRespond } from './restaurantWhatsappAiPreferences.js';

test('tenant preferences default to automatic and validate strict partial updates', () => {
  assert.equal(DEFAULT_WHATSAPP_AI_PREFERENCES.whatsappAiEnabled, true);
  assert.equal(DEFAULT_WHATSAPP_AI_PREFERENCES.whatsappAiMinDelaySeconds, 3);
  assert.equal(normalizeWhatsappAiPreferences({}).whatsappAiEnabled, undefined);
  assert.equal(normalizeWhatsappAiPreferences({ whatsappAiEnabled: false }).whatsappAiEnabled, false);
  for (const delay of [-1, 16, 1.5, '3', null, NaN]) {
    assert.throws(() => normalizeWhatsappAiPreferences({ whatsappAiMinDelaySeconds: delay }));
  }
  assert.throws(() => normalizeWhatsappAiPreferences({ whatsappAiEnabled: 'false' }));
  assert.throws(() => normalizeWhatsappAiPreferences({ whatsappAiTypingEnabled: null }));
  assert.equal(normalizeWhatsappAiPreferences({ whatsappAiMinDelaySeconds: 0 }).whatsappAiMinDelaySeconds, 0);
});

test('manual mode and business hours gate only the AI of the specified tenant', () => {
  const a = { ...DEFAULT_WHATSAPP_AI_PREFERENCES, isOpenForOrders: false, businessHours: null, timezone: 'America/Fortaleza' };
  const b = { ...a, whatsappAiEnabled: false };
  assert.equal(whatsappAiMayRespond(a), true);
  assert.equal(whatsappAiMayRespond(b), false);
  assert.equal(whatsappAiMayRespond({ ...a, whatsappAiBusinessHoursOnly: true }), false);
  assert.equal(whatsappAiMayRespond({ ...a, isOpenForOrders: true, whatsappAiBusinessHoursOnly: true }), true);
});
