import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma } from '@prisma/client';
import { createRestaurantWithPublicSlug, restaurantSlugStem } from './createRestaurantWithPublicSlug.js';

const store = { name: 'Cantina da Ana!', email: 'ana@example.test', whatsapp: '11999999999', category: 'RESTAURANTE', logo: '/logo.webp', coverImage: '/capa.webp' };

test('o nome vira um endereço legível, válido e distinto das rotas da plataforma', () => {
  for (const [name, expected] of [
    ['  Açaí & Café da Júlia! ', 'acai-cafe-da-julia'], ['Pizzaria 42', 'pizzaria-42'],
    ['AdMiN', 'restaurante-admin'], ['Super_Admin', 'restaurante-super-admin'],
    ['Pedidos', 'restaurante-pedidos'], ['Ativar', 'restaurante-ativar'],
    ['  🍕🍕 ', 'restaurante'], ['Ki', 'restaurante-ki'],
    ['a'.repeat(41) + ' ' + 'b'.repeat(77), 'a'.repeat(41)],
  ]) assert.equal(restaurantSlugStem(name), expected);
});

test('respeita endereços existentes e legados, e tenta o próximo número se perder uma disputa', async () => {
  const attempts: unknown[] = [];
  const tx = { $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const query = sql.join('?');
    if (query.includes('UNION ALL')) {
      assert.match(query, /FROM "RestaurantLegacySlug"/);
      return [{ slug: 'cantina-da-ana' }, { slug: 'cantina-da-ana-2' }, { slug: 'cantina-da-ana-5' }];
    }
    assert.match(query, /ON CONFLICT \(slug\) DO NOTHING RETURNING/);
    assert.equal(values[0], store.name);
    attempts.push(values[1]);
    return attempts.length === 1 ? [] : [{ id: 7, name: store.name, slug: values[1] }];
  } } as unknown as Prisma.TransactionClient;
  const created = await createRestaurantWithPublicSlug(tx, store);
  assert.deepEqual(attempts, ['cantina-da-ana-3', 'cantina-da-ana-4']);
  assert.deepEqual(created, { id: 7, name: store.name, slug: 'cantina-da-ana-4' });
});

test('usa o nome sem sufixo quando livre e propaga erros de outras restrições', async () => {
  const duplicateEmail = new Error('Restaurant_email_key');
  let inserts = 0;
  const tx = { $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
    if (sql.join('?').includes('UNION ALL')) return [];
    inserts++;
    assert.equal(values[1], 'cantina-da-ana');
    throw duplicateEmail;
  } } as unknown as Prisma.TransactionClient;
  await assert.rejects(createRestaurantWithPublicSlug(tx, store), duplicateEmail);
  assert.equal(inserts, 1);
});
