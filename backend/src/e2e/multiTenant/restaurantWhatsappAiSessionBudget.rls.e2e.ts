import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { withTenantDbContext } from '../../database/tenantDbContext.js';
import { claimRestaurantWhatsappAiInbound } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiConversationService.js';
import { prisma, runtimePrisma, resetTenantE2EDatabase, seedTenantE2EFixture } from './tenantE2EHarness.js';

test('WhatsApp AI session, replay and monthly budgets stay isolated under concurrent requests', { timeout: 120_000 }, async () => {
  const env = {
    RESTAURANT_WHATSAPP_AI_ENABLED: 'true',
    RESTAURANT_WHATSAPP_AI_PILOT_IDS: '',
    RESTAURANT_WHATSAPP_AI_IDENTITY_KEY: '12'.repeat(32),
    RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS: '800',
    RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS: '1600',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  await resetTenantE2EDatabase();
  try {
    const fixture = await seedTenantE2EFixture();
    const a = fixture.restaurants.a.id;
    const b = fixture.restaurants.b.id;
    Object.assign(process.env, { ...env, RESTAURANT_WHATSAPP_AI_PILOT_IDS: [a, b].join(',') });
    await prisma.restaurantSettings.updateMany({
      where: { restaurantId: { in: [a, b] } }, data: { whatsappEnabled: true },
    });
    const inputA = { instanceName: ['gastronexa-test', a, '0123456789abcdef'].join('-'), webhookToken: 'a'.repeat(64) };
    const inputB = { instanceName: ['gastronexa-test', b, 'fedcba9876543210'].join('-'), webhookToken: 'b'.repeat(64) };
    for (const [restaurantId, input] of [[a, inputA], [b, inputB]] as const) {
      const hash = createHash('sha256').update(input.webhookToken).digest('hex');
      await prisma.$executeRaw`
        INSERT INTO "RestaurantWhatsappConnection" ("restaurantId", "provider", "externalInstanceId", "instanceTokenCiphertext", "webhookSecretHash", "status")
        VALUES (${restaurantId}, 'EVOLUTION', ${input.instanceName}, 'fixture-only', ${hash}, 'CONNECTED')
      `;
    }
    const message = (instance: string, id: string, phone = '5585999991234') => ({
      event: 'messages.upsert', instance,
      data: { key: { id, remoteJid: phone + '@s.whatsapp.net', fromMe: false },
        messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'Private test text' } },
    });
    assert.equal((await claimRestaurantWhatsappAiInbound({ ...inputA, webhookToken: inputB.webhookToken },
      message(inputA.instanceName, 'msg-1'))).status, 'REJECTED');
    const duplicates = await Promise.all(Array.from({ length: 4 }, () =>
      claimRestaurantWhatsappAiInbound(inputA, message(inputA.instanceName, 'msg-1'))));
    const sessionA = duplicates.find(item => item.status === 'CLAIMED');
    assert.ok(sessionA?.status === 'CLAIMED');
    assert.equal(duplicates.filter(item => item.status === 'CLAIMED').length, 1);
    assert.equal(duplicates.filter(item => item.status === 'DUPLICATE').length, 3);
    const sessionB = await claimRestaurantWhatsappAiInbound(inputB, message(inputB.instanceName, 'msg-1'));
    assert.equal(sessionB.status, 'CLAIMED');
    if (sessionB.status !== 'CLAIMED') throw new Error('Expected B claim');
    assert.equal((await claimRestaurantWhatsappAiInbound(inputA, message(inputA.instanceName, 'msg-2'))).status, 'BUSY');
    const [aRows, bRows] = await Promise.all([a, b].map(restaurantId =>
      withTenantDbContext(restaurantId, db => db.$queryRaw<Array<{ conversationKey: string }>>`
        SELECT "conversationKey" FROM "RestaurantWhatsappAiConversation"
      `)));
    assert.equal(aRows.length, 1);
    assert.equal(bRows.length, 1);
    assert.notEqual(aRows[0].conversationKey, bRows[0].conversationKey);
    assert.deepEqual(await runtimePrisma.$queryRaw`SELECT "conversationKey" FROM "RestaurantWhatsappAiConversation"`, []);
    await withTenantDbContext(b, async db => {
      assert.equal(await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiConversation" SET "phase" = 'HUMAN_HANDOFF'
        WHERE "restaurantId" = ${a} AND "conversationKey" = ${aRows[0].conversationKey}
      `, 0);
    });
    const competingA = await claimRestaurantWhatsappAiInbound(inputA, message(inputA.instanceName, 'msg-3', '5585888881234'));
    assert.equal(competingA.status, 'CLAIMED');
    if (competingA.status !== 'CLAIMED') throw new Error('Expected second A claim');
    const reservesA = await Promise.all([sessionA.reserveText(), competingA.reserveText()]);
    assert.equal(reservesA.filter(Boolean).length, 1, 'two customers share one tenant cap');
    const holdA = reservesA[0] || reservesA[1];
    assert.ok(holdA);
    const holder = reservesA[0] ? sessionA : competingA;
    const other = reservesA[0] ? competingA : sessionA;
    const holdB = await sessionB.reserveText();
    assert.ok(holdB);
    assert.equal(await holder.reserveText(), null, 'same event cannot reserve twice');
    assert.equal(await holder.finish('AWAITING_DETAILS'), false, 'cannot finish unsettled hold');
    assert.equal(await other.reserveText(), null, 'budget exhausted');
    const [global] = await prisma.$queryRaw<Array<{ encumberedMicros: bigint }>>`
      SELECT "encumberedMicros" FROM "RestaurantWhatsappAiPlatformBudget"
    `;
    assert.equal(global.encumberedMicros, 1600n);
    await withTenantDbContext(b, async db => {
      assert.deepEqual(await db.$queryRaw`
        SELECT "eventKey" FROM "RestaurantWhatsappAiReservation" WHERE "restaurantId" = ${a}
      `, []);
      assert.equal(await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiTenantBudget" SET "encumberedMicros" = 0 WHERE "restaurantId" = ${a}
      `, 0);
      await assert.rejects(db.$executeRaw`
        INSERT INTO "RestaurantWhatsappAiConversation" ("restaurantId", "conversationKey", "expiresAt")
        VALUES (${a}, ${'f'.repeat(64)}, CURRENT_TIMESTAMP)
      `);
    });
    const usage = { inputTokens: 100, outputTokens: 20 };
    assert.deepEqual(await Promise.all([holdA.settle(usage), holdA.settle(usage)]), [true, true]);
    assert.equal(await holdA.settle({ inputTokens: 200, outputTokens: 20 }), false);
    const [after] = await withTenantDbContext(a, db => db.$queryRaw<Array<{ encumberedMicros: bigint }>>`
      SELECT "encumberedMicros" FROM "RestaurantWhatsappAiTenantBudget" WHERE "restaurantId" = ${a}
    `);
    assert.equal(after.encumberedMicros, 20n, 'settlement releases only the unused hold, once');
    assert.equal(await holder.finish('AWAITING_DETAILS'), true);
    assert.equal(await holder.finish('AWAITING_ORDER'), false);
    assert.equal(await other.finish('AWAITING_ORDER'), true);
    assert.equal(await holdB.markUncertain(), false, 'uncertain hold retained');
    assert.equal(await sessionB.finish('AWAITING_ORDER'), false);
    assert.equal(await sessionB.finish('HUMAN_HANDOFF'), true);
    const next = await claimRestaurantWhatsappAiInbound(inputA, message(inputA.instanceName, 'msg-4'));
    if (next.status !== 'CLAIMED') throw new Error('Expected next A claim');
    assert.equal(await next.reserveText(), null, 'uncertain provider cost pauses future inference');
    await next.finish('AWAITING_ORDER');
    const nextB = await claimRestaurantWhatsappAiInbound(inputB, message(inputB.instanceName, 'msg-5'));
    if (nextB.status !== 'CLAIMED') throw new Error('Expected next B claim');
    assert.equal(nextB.phase, 'HUMAN_HANDOFF');
    assert.equal(await nextB.reserveText(), null);
    assert.equal(await nextB.finish('AWAITING_ORDER'), false);
    assert.equal(await nextB.finish('HUMAN_HANDOFF'), true);
    await prisma.restaurantSettings.update({ where: { restaurantId: a }, data: { whatsappEnabled: false } });
    assert.equal((await claimRestaurantWhatsappAiInbound(inputA, message(inputA.instanceName, 'msg-6'))).status, 'REJECTED');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(), runtimePrisma.$disconnect()]);
  }
});
