import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { restaurantCategorySchema } from '../../../validators/RestaurantValidator.js';
import { initialStorefronts } from './initialStorefronts.js';

const publicDirectory = new URL('../../../../../frontend/public/', import.meta.url);

test('todos os ramos têm fotos publicadas de perfil e capa e dois banners ativos e ordenados', async () => {
  assert.deepEqual(Object.keys(initialStorefronts).sort(), [...restaurantCategorySchema.options].sort());
  for (const [category, storefront] of Object.entries(initialStorefronts)) {
    assert.notEqual(storefront.logo, storefront.coverImage, category);
    assert.deepEqual(storefront.banners.map((banner) => banner.position), [0, 1], category);
    assert.equal(new Set(storefront.banners.map((banner) => banner.image)).size, 2, category);
    for (const banner of storefront.banners) {
      assert.ok(banner.active && banner.title && banner.highlight && banner.buttonLabel, category);
    }

    const photos = [storefront.logo, storefront.coverImage, ...storefront.banners.map((banner) => banner.image)];
    for (const path of new Set(photos)) {
      assert.match(path, /^\/(?:cardapio-inicial|demo|marketing-vitrines(?:\/cardapios)?)\/[a-z0-9-]+\.webp$/u);
      const metadata = await sharp(fileURLToPath(new URL(path.slice(1), publicDirectory))).metadata();
      assert.equal(metadata.format, 'webp', path);
      assert.ok(metadata.width >= 320 && metadata.height >= 240, path);
      if (path === storefront.coverImage) assert.ok(metadata.width >= 800 && metadata.width > metadata.height, path);
    }
  }
});
