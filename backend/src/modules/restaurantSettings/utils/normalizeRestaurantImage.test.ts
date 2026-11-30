import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeRestaurantImage } from './normalizeRestaurantImage.js';

test('aceita URL HTTPS persistente', () => {
  assert.equal(
    normalizeRestaurantImage('https://cdn.example.com/logo.webp'),
    'https://cdn.example.com/logo.webp',
  );
});

test('aceita imagem WebP codificada em data URL', () => {
  const image = 'data:image/webp;base64,UklGRg==';
  assert.equal(normalizeRestaurantImage(image), image);
});

test('rejeita URL blob temporária', () => {
  assert.throws(
    () => normalizeRestaurantImage('blob:http://localhost:5173/temporaria'),
    /temporária/,
  );
});

test('rejeita texto que não representa imagem', () => {
  assert.throws(() => normalizeRestaurantImage('logo-local'), /inválido/);
});

test('preserva fotos do catálogo inicial ao atualizar a marca e os banners', () => {
  for (const image of [
    '/cardapio-inicial/espresso.webp',
    '/marketing-vitrines/cardapios/acai.webp',
    '/marketing-vitrines/hero-restaurantes-1440.webp',
    '/demo/pizza-hero.webp',
  ]) {
    assert.equal(normalizeRestaurantImage(image), image);
  }
  for (const image of ['/outra-pasta/logo.webp', '/demo/../marca.webp', '//site.test/logo.webp', '/demo/logo.svg']) {
    assert.throws(() => normalizeRestaurantImage(image), /inválido/);
  }
});
