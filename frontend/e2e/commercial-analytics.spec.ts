import { expect, test } from '@playwright/test';

const official = 'https://www.gastronexa.com.br';
const solution = '/solucoes/cardapio-digital';
const preference = 'gastronexa:commercial-analytics:v1';

test('commercial analytics requires consent, sends only approved events and honors revocation', async ({
  page,
  request,
}) => {
  let googleRequests = 0;
  await page.route('https://**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'www.googletagmanager.com') {
      googleRequests += 1;
      await route.fulfill({
        contentType: 'application/javascript',
        body: 'window.__mockGoogleTagLoaded = true;',
      });
    } else if (url.origin === official) {
      const response = await request.get(url.pathname);
      await route.fulfill({ response });
    } else {
      await route.abort();
    }
  });

  await page.goto(official + solution);
  const accept = page.getByRole('button', { name: 'Aceitar cookies de análise' });
  const decline = page.getByRole('button', { name: 'Recusar cookies de análise' });
  const preferences = page.getByRole('button', { name: 'Preferências de cookies' });
  await expect(accept).toBeVisible();
  expect(googleRequests).toBe(0);
  await decline.click();
  expect(await page.evaluate((key) => localStorage.getItem(key), preference)).toBe('denied');
  await page.reload();
  await expect(accept).toBeHidden();
  expect(googleRequests).toBe(0);

  await preferences.click();
  await accept.click();
  await expect.poll(() => googleRequests).toBe(1);
  const commands = () =>
    page.evaluate(() => {
      const layer = (
        window as Window & { dataLayer?: ArrayLike<unknown>[] }
      ).dataLayer;
      return (layer || []).map((entry) => Array.from(entry));
    });
  const before = await commands();
  expect(before).toContainEqual([
    'event',
    'page_view',
    expect.objectContaining({
      page_location: official + solution,
      send_to: 'G-XWQS254MB2',
    }),
  ]);

  // Prevent the test from leaving the fixture while retaining the real click handler.
  await page.evaluate(() =>
    document.addEventListener('click', (event) => event.preventDefault()),
  );
  await page.getByRole('link', { name: 'Solicitar teste grátis' }).first().click();
  expect(await commands()).toContainEqual([
    'event',
    'trial_cta_click',
    expect.objectContaining({ send_to: 'G-XWQS254MB2' }),
  ]);

  await preferences.click();
  await decline.click();
  expect(
    await page.evaluate(() => Reflect.get(window, 'ga-disable-G-XWQS254MB2')),
  ).toBe(true);
  const count = (await commands()).filter((entry) => entry[0] === 'event').length;
  await page.getByRole('link', { name: 'Solicitar teste grátis' }).first().click();
  expect((await commands()).filter((entry) => entry[0] === 'event')).toHaveLength(count);
  await page.reload();
  expect(googleRequests).toBe(1);
});

test('the controller fails closed on unrelated hosts, tenant paths and unsafe query strings', async ({
  page,
  request,
}) => {
  const script = await (await request.get('/commercial-analytics-v1.js')).text();
  await page.route('https://**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/commercial-analytics-v1.js') {
      await route.fulfill({ contentType: 'application/javascript', body: script });
      return;
    }
    if (url.hostname === 'www.googletagmanager.com') {
      throw new Error('Google must not be requested on excluded pages');
    }
    await route.fulfill({
      contentType: 'text/html',
      body: '<html><head><script defer src="/commercial-analytics-v1.js"></script></head><body>Fixture</body></html>',
    });
  });
  for (const url of [
    'https://restaurant.example/',
    official + '/north-pizza',
    official + '/north-pizza/admin',
    official + '/ativar/restaurante?acompanhar=1',
    official + solution + '?email=private%40example.com',
  ]) {
    await page.goto(url);
    await expect(page.locator('#gx-analytics-preferences')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, 'dataLayer'))).toBeUndefined();
  }
});
