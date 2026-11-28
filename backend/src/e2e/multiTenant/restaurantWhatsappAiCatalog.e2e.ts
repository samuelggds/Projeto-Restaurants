import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { prepareRestaurantWhatsappAiCatalog } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiCatalogService.js';
import { prisma, resetTenantE2EDatabase, seedTenantE2EFixture } from './tenantE2EHarness.js';

test('restaurant WhatsApp AI catalog and quotes are bound to authenticated instance and tenant', { timeout: 90_000 }, async (t) => {
  await resetTenantE2EDatabase();
  const fixture = await seedTenantE2EFixture();
  const a = fixture.restaurants.a.id;
  const b = fixture.restaurants.b.id;
  const previousEnabled = process.env.RESTAURANT_WHATSAPP_AI_ENABLED;
  const previousIds = process.env.RESTAURANT_WHATSAPP_AI_PILOT_IDS;
  t.after(() => {
    if (previousEnabled === undefined) delete process.env.RESTAURANT_WHATSAPP_AI_ENABLED;
    else process.env.RESTAURANT_WHATSAPP_AI_ENABLED = previousEnabled;
    if (previousIds === undefined) delete process.env.RESTAURANT_WHATSAPP_AI_PILOT_IDS;
    else process.env.RESTAURANT_WHATSAPP_AI_PILOT_IDS = previousIds;
  });
  process.env.RESTAURANT_WHATSAPP_AI_ENABLED = 'true';
  process.env.RESTAURANT_WHATSAPP_AI_PILOT_IDS = `${a},${b}`;
  await prisma.restaurantSettings.updateMany({
    where: { restaurantId: { in: [a, b] } },
    data: { whatsappEnabled: true, acceptsPickup: true, isOpenForOrders: true },
  });
  const inputA = { instanceName: `gastronexa-test-${a}-0123456789abcdef`, webhookToken: 'a'.repeat(64) };
  const inputB = { instanceName: `gastronexa-test-${b}-fedcba9876543210`, webhookToken: 'b'.repeat(64) };
  for (const [restaurantId, input] of [[a, inputA], [b, inputB]] as const) {
    const hash = createHash('sha256').update(input.webhookToken).digest('hex');
    await prisma.$executeRaw`
      INSERT INTO "RestaurantWhatsappConnection" ("restaurantId", "provider", "externalInstanceId", "instanceTokenCiphertext", "webhookSecretHash", "status")
      VALUES (${restaurantId}, 'EVOLUTION', ${input.instanceName}, 'fixture-only', ${hash}, 'CONNECTED')
    `;
  }
  assert.equal(await prepareRestaurantWhatsappAiCatalog({ ...inputA, webhookToken: inputB.webhookToken }), null);
  assert.equal(await prepareRestaurantWhatsappAiCatalog({ ...inputB, webhookToken: inputA.webhookToken }), null);
  const [catalogA, catalogB] = await Promise.all([
    prepareRestaurantWhatsappAiCatalog(inputA),
    prepareRestaurantWhatsappAiCatalog(inputB),
  ]);
  assert.ok(catalogA);
  assert.ok(catalogB);
  assert.deepEqual(catalogA.catalog, [{ ref: 1, name: fixture.products.a.name, priceCents: 2500 }]);
  assert.deepEqual(catalogB.catalog, [{ ref: 1, name: fixture.products.b.name, priceCents: 3500 }]);
  const request = JSON.stringify({ kind: 'QUOTE_PICKUP', items: [{ ref: 1, quantity: 2 }] });
  assert.deepEqual(await catalogA.quotePickup(request), { totalCents: 5000, currency: 'BRL' });
  assert.deepEqual(await catalogB.quotePickup(request), { totalCents: 7000, currency: 'BRL' });
  assert.equal(await catalogA.quotePickup(JSON.stringify({ kind: 'QUOTE_PICKUP', restaurantId: b, items: [{ ref: 1, quantity: 1 }] })), null);
  assert.equal(await catalogA.quotePickup(JSON.stringify({ kind: 'QUOTE_PICKUP', items: [{ ref: 999, quantity: 1 }] })), null);
  assert.equal(await prisma.order.count({ where: { restaurantId: { in: [a, b] } } }), await prisma.order.count());
  await prisma.product.update({ where: { id: fixture.products.a.id }, data: { price: 30 } });
  assert.equal(await catalogA.quotePickup(request), null, 'stale price must require a fresh catalog');
  await prisma.restaurantSettings.update({ where: { restaurantId: b }, data: { whatsappEnabled: false } });
  assert.equal(await catalogB.quotePickup(request), null);
  process.env.RESTAURANT_WHATSAPP_AI_ENABLED = 'false';
  assert.equal(await prepareRestaurantWhatsappAiCatalog(inputA), null);
});
