import { expect, test } from '@playwright/test';
import path from 'node:path';

test('o cadastro mostra dados e fotos no cardápio oficial, com carrossel e navegação fixa na prévia', async ({
  page,
}) => {
  test.slow();
  const writes: string[] = [];
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { pathname: endpoint, hostname } = new URL(request.url());
    if (hostname === 'fonts.googleapis.com' || hostname === 'fonts.gstatic.com') {
      return route.abort();
    }
    if (request.isNavigationRequest() && endpoint === '/ativar/restaurante') {
      const response = await route.fetch();
      return route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': "frame-src 'self'; frame-ancestors 'none'",
        },
      });
    }
    if (!['xhr', 'fetch'].includes(request.resourceType())) return route.fallback();
    if (request.method() === 'POST') writes.push(endpoint);
    if (endpoint.endsWith('/restaurant-trials/availability')) {
      return route.fulfill({ json: { available: true, manualApproval: true } });
    }
    if (endpoint.endsWith('/platform/plans')) {
      return route.fulfill({
        json: { plans: [{ code: 'BASICO', name: 'Entrada', monthlyFee: 79.9, trialDays: 7 }] },
      });
    }
    return route.fulfill({ status: 401, json: {} });
  });

  await page.goto('/ativar/restaurante?modelo=pizzaria');
  await page.getByLabel('Nome do restaurante').fill('Pizzaria do Farol');
  await page.getByLabel('Tipo de restaurante').selectOption('PIZZARIA');
  const iframe = page.locator('iframe[title="Prévia do cardápio"]');
  const preview = iframe.contentFrame();
  await expect(
    preview.getByRole('heading', { name: 'Pizzaria do Farol', exact: true }),
  ).toBeVisible();
  await expect(preview.getByRole('status', { name: /^Fechado temporariamente/ })).toBeVisible();
  await expect(preview.getByAltText('Capa do restaurante Pizzaria do Farol')).toHaveAttribute(
    'src',
    '/demo/pizza-hero.webp',
  );
  const activeSlide = preview.locator('[aria-roledescription="slide"][aria-hidden="false"]');
  await expect(preview.locator('[aria-roledescription="slide"]')).toHaveCount(2);
  const first = await activeSlide.getAttribute('aria-label');
  await expect(activeSlide).not.toHaveAttribute('aria-label', first!, { timeout: 7500 });

  const photo = path.resolve('public/demo/pizza-hero.webp');
  await page.getByText('Capa e foto de perfil', { exact: true }).click();
  await page.getByLabel('Foto da capa').setInputFiles(photo);
  await expect(preview.getByAltText('Capa do restaurante Pizzaria do Farol')).toHaveAttribute(
    'src',
    /^data:image\//,
  );
  await page.getByLabel('Foto do perfil').setInputFiles(photo);
  await expect(preview.locator('.cover-logo img')).toHaveAttribute('src', /^data:image\//);

  await page.getByRole('button', { name: 'Digitar meus produtos' }).click();
  await page.getByLabel('Nome do produto').fill('Pizza do Farol');
  await page.getByLabel('Preço em reais').fill('42.50');
  await page.getByLabel('Escolher foto do produto').setInputFiles(photo);
  await expect(preview.getByAltText('Pizza do Farol', { exact: true }).first()).toHaveAttribute(
    'src',
    /^data:image\//,
  );
  await expect(
    preview.getByRole('heading', { name: 'Pizza do Farol', exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole('group', { name: 'Seções da prévia' })
    .getByRole('button', { name: 'Produtos' })
    .click();
  const geometry = () =>
    iframe.evaluate((element: HTMLIFrameElement) => {
      const doc = element.contentDocument!;
      const nav = doc.querySelector('nav[aria-label="Navegação principal"]')!;
      return {
        gap: Math.abs(doc.documentElement.clientHeight - nav.getBoundingClientRect().bottom),
        y: doc.defaultView!.scrollY,
        width: doc.defaultView!.innerWidth,
      };
    });
  expect((await geometry()).y).toBeGreaterThan(0);
  expect((await geometry()).width).toBeGreaterThan(370);
  expect((await geometry()).gap).toBeLessThan(2);
  await page
    .getByRole('group', { name: 'Seções da prévia' })
    .getByRole('button', { name: 'Topo' })
    .click();
  expect((await geometry()).y).toBe(0);
  expect((await geometry()).gap).toBeLessThan(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await geometry()).width).toBeLessThanOrEqual(390);
  expect((await geometry()).gap).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(writes.filter((endpoint) => !endpoint.endsWith('/auth/refresh'))).toEqual([]);
});
