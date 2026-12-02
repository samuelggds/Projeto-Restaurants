import { expect, test } from '@playwright/test';

const official = 'https://www.gastronexa.com.br';
const article = '/recursos/blog/como-montar-delivery-proprio';
const preference = 'gastronexa:commercial-analytics:v1';

test('blog analytics uses existing consent and does not load on excluded pages', async ({ page, request }) => {
  let googleRequests = 0;
  const controller = await (await request.get('/commercial-analytics-blog-v1.js')).text();
  await page.route('https://**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'www.googletagmanager.com') {
      googleRequests += 1;
      await route.fulfill({ contentType: 'application/javascript', body: '/* GA mock */' });
    } else if (url.pathname === '/commercial-analytics-blog-v1.js') {
      await route.fulfill({ contentType: 'application/javascript', body: controller });
    } else if (url.origin === official && url.pathname === article) {
      await route.fulfill({ response: await request.get(url.pathname) });
    } else if (url.origin === official && url.pathname.endsWith('.css')) {
      await route.fulfill({ response: await request.get(url.pathname) });
    } else {
      await route.fulfill({
        contentType: 'text/html',
        body: '<html><head><script defer src="/commercial-analytics-blog-v1.js"></script></head><body>Excluded</body></html>',
      });
    }
  });

  await page.goto(official + article);
  await expect(page.getByRole('button', { name: 'Aceitar cookies de análise' })).toBeVisible();
  expect(googleRequests).toBe(0);
  await page.getByRole('button', { name: 'Recusar cookies de análise' }).click();
  expect(await page.evaluate((key) => localStorage.getItem(key), preference)).toBe('denied');
  await page.reload();
  expect(googleRequests).toBe(0);
  await page.getByRole('button', { name: 'Preferências de cookies' }).click();
  await page.getByRole('button', { name: 'Aceitar cookies de análise' }).click();
  await expect.poll(() => googleRequests).toBe(1);
  const commands = await page.evaluate(() => {
    const layer = (window as Window & { dataLayer?: ArrayLike<unknown>[] }).dataLayer;
    return (layer || []).map((entry) => Array.from(entry));
  });
  expect(commands).toContainEqual([
    'event',
    'page_view',
    expect.objectContaining({ page_location: official + article, send_to: 'G-XWQS254MB2' }),
  ]);
  for (const url of [
    official + article + '?email=private%40example.com',
    official + '/recursos/blog/unknown',
    official + '/north-pizza/admin',
    'https://restaurant.example' + article,
  ]) {
    await page.goto(url);
    await expect(page.locator('#gx-analytics-preferences')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, 'dataLayer'))).toBeUndefined();
  }
  expect(googleRequests).toBe(1);
});
