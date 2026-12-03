import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { initialStorefronts } from '../src/modules/restaurants/services/initialStorefronts.js';
import { trialMenus } from '../src/modules/restaurants/services/seedRestaurantTrialMenu.js';

// The web and API images build from separate Docker contexts. Ship the preview with
// the web bundle and check its snapshot against the same data used at approval.
const file = new URL('../../frontend/src/pages/Marketing/onboarding/signupStorefrontCatalog.json', import.meta.url);
const catalog = Object.fromEntries(Object.entries(initialStorefronts).map(([key, storefront]) => {
  const products = trialMenus[key as keyof typeof trialMenus].map(([category, name, description, price, image]) => (
    { name, description, category, price, image }
  ));
  return [key, {
    logo: storefront.logo,
    cover: storefront.coverImage,
    banners: storefront.banners.map(banner => ({ ...banner, description: '' })),
    products,
  }];
}));

if (process.argv.includes('--write')) {
  await writeFile(file, JSON.stringify(catalog, null, 2) + '\n');
} else {
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), catalog,
    'Atualize os modelos da prévia com npm run signup:catalog no backend.');
}
