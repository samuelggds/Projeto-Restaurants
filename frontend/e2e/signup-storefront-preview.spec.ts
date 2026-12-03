import { expect, test } from '@playwright/test';
import path from 'node:path';
import { isSignupApiRoute } from './helpers/signupApiRoute';

test('o cadastro mostra dados e fotos no cardápio oficial, com carrossel e navegação fixa na prévia', async ({
  page,
}) => {
  test.slow();
  const writes: string[] = [];
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Observe writes independently of routing, including unexpected endpoints.
  page.on('request', (request) => {
    if (request.method() === 'POST' && ['xhr', 'fetch'].includes(request.resourceType())) {
      writes.push(new URL(request.url()).pathname);
    }
  });
  await page.route(
    (url) => ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname),
    (route) => route.abort(),
  );
  await page.route(
    (url) => url.pathname === '/ativar/restaurante',
    async (route) => {
      if (!route.request().isNavigationRequest()) return route.fallback();
      const response = await route.fetch();
      return route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': "frame-src 'self'; frame-ancestors 'none'",
        },
      });
    },
  );
  await page.route(isSignupApiRoute, async (route) => {
    const request = route.request();
    const { pathname: endpoint } = new URL(request.url());
    if (!['xhr', 'fetch'].includes(request.resourceType())) return route.fallback();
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
  await expect(iframe).toHaveAttribute('data-preview-ready', 'true');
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
  // Read each viewport atomically from the parent. Avoid repeated locator
  // polling/injected-script calls against a sandboxed frame during resize.
  const geometry = () =>
    page.evaluate(() => {
      const element = document.querySelector<HTMLIFrameElement>('iframe[title="Prévia do cardápio"]');
      const doc = element?.contentDocument;
      const nav = doc?.querySelector('nav[aria-label="Navegação principal"]');
      if (!doc?.defaultView || !nav) throw new Error('Prévia ou navegação indisponível');
      return {
        gap: Math.abs(doc.documentElement.clientHeight - nav.getBoundingClientRect().bottom),
        y: doc.defaultView.scrollY,
        width: doc.defaultView.innerWidth,
      };
    });
  const desktopProducts = await geometry();
  expect(desktopProducts.y).toBeGreaterThan(0);
  expect(desktopProducts.width).toBeGreaterThan(370);
  expect(desktopProducts.gap).toBeLessThan(2);
  await page
    .getByRole('group', { name: 'Seções da prévia' })
    .getByRole('button', { name: 'Topo' })
    .click();
  const desktopTop = await geometry();
  expect(desktopTop.y).toBe(0);
  expect(desktopTop.gap).toBeLessThan(2);
  await page.setViewportSize({ width: 390, height: 844 });
  // The compact layout must not keep an offscreen storefront alive while
  // the form is edited. The actual user action opens the same live preview.
  await expect(iframe).toHaveCount(0);
  const signupUrl = page.url();
  await page.getByRole('button', { name: 'Ver prévia do meu cardápio' }).click();
  await expect(page).toHaveURL(signupUrl);
  await expect(iframe).toHaveAttribute('sandbox', 'allow-same-origin allow-scripts');
  await expect(iframe).toHaveAttribute('src', '/vitrine-demo.html?view=cadastro');
  // The new mobile frame has its own document and React root. Wait for the
  // current draft to be rendered before accessing its DOM, then inspect that
  // actual document from the parent instead of injecting into a new frame.
  await expect(iframe).toHaveAttribute('data-preview-ready', 'true');
  const mobileContent = await page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Prévia do cardápio"]');
    const doc = frame?.contentDocument;
    const heading = Array.from(doc?.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]') ?? []).find(
      (element) => element.textContent?.trim() === 'Pizzaria do Farol',
    );
    const rect = heading?.getBoundingClientRect();
    const style = heading && doc?.defaultView?.getComputedStyle(heading);
    const visible = !!rect && rect.width > 0 && rect.height > 0 && !!style &&
      style.display !== 'none' && style.visibility === 'visible';
    return {
      headingVisible: visible,
      cover: doc?.querySelector('img[alt="Capa do restaurante Pizzaria do Farol"]')?.getAttribute('src'),
      product: doc?.querySelector('img[alt="Pizza do Farol"]')?.getAttribute('src'),
    };
  });
  expect(mobileContent.headingVisible).toBe(true);
  expect(mobileContent.cover).toMatch(/^data:image\//);
  expect(mobileContent.product).toMatch(/^data:image\//);
  const mobile = await geometry();
  expect(mobile.width).toBeLessThanOrEqual(390);
  expect(mobile.gap).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Voltar ao cadastro' }).click();
  await expect(page).toHaveURL(signupUrl);
  await expect(page.getByRole('heading', { name: 'Cadastre seu restaurante' })).toBeFocused();
  await expect(iframe).toHaveCount(0);
  await expect(page.getByLabel('Nome do restaurante')).toHaveValue('Pizzaria do Farol');
  await expect(page.getByLabel('Tipo de restaurante')).toHaveValue('PIZZARIA');
  await expect(page.getByLabel('Nome do produto')).toHaveValue('Pizza do Farol');
  expect(writes.filter((endpoint) => !endpoint.endsWith('/auth/refresh'))).toEqual([]);
});
