import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { signupStorefrontSchema, storefrontImageIds } from './trialSignupStorefront.js';

test('a vitrine guarda apenas referências opacas, e distingue os banners padrão da escolha por nenhum banner', () => {
  const coverImageId = randomUUID();
  const imageId = randomUUID();
  const choices = signupStorefrontSchema.parse({coverImageId, banners: [{title: '  Novidades  ', templateIndex: 0, imageId}]});
  assert.deepEqual(choices.banners, [{title: 'Novidades', templateIndex: 0, imageId}]);
  assert.deepEqual(storefrontImageIds(choices), [coverImageId, imageId]);
  assert.equal(signupStorefrontSchema.parse({}).banners, undefined);
  assert.deepEqual(signupStorefrontSchema.parse({banners: []}).banners, []);
  for (const invalid of [
    {logoImageId: 'https://example.test/logo.webp'},
    {ownerKey: 'titular'},
    {banners: [{title: '   '}]},
    {banners: [{title: 'Oferta', image: 'data:image/png;base64,123'}]},
    {banners: [{title: 'Oferta', templateIndex: 2}]},
    {banners: [{title: 'Oferta', description: 'x'.repeat(181)}]},
    {banners: Array.from({length: 9}, () => ({title: 'Destaque'}))},
  ]) assert.equal(signupStorefrontSchema.safeParse(invalid).success, false);
});
