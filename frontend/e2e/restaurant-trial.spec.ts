import { expect, test } from '@playwright/test';
import path from 'node:path';
import { isSignupApiRoute } from './helpers/signupApiRoute';

const externalFont = /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//;

test('solicita o teste grátis sem cartão e recebe o prazo e o painel após a aprovação', async ({
  page,
  browser,
}) => {
  const email = 'proprietaria@example.test';
  let status: 'PENDING' | 'APPROVED' = 'PENDING';
  const requests: string[] = [];
  await page.route(isSignupApiRoute, async (route) => {
    const req = route.request();
    if (externalFont.test(req.url())) return route.abort();
    if (!['xhr', 'fetch'].includes(req.resourceType())) return route.fallback();
    const endpoint = new URL(req.url()).pathname.replace(/^\/api(?=\/)/, '');
    const json = (body: unknown, code = 200) => route.fulfill({ json: body, status: code });
    if (req.method() === 'POST' && endpoint.startsWith('/restaurant-trials/'))
      requests.push(endpoint.split('/').at(-1)!);
    if (endpoint === '/auth/refresh') return json({}, 401);
    if (endpoint === '/restaurant-trials/availability')
      return json({ available: true, manualApproval: true });
    if (endpoint === '/platform/plans')
      return json({
        plans: [
          { code: 'BASICO', name: 'Entrada', monthlyFee: 79.9, trialDays: 7 },
          { code: 'PREMIUM', name: 'Avançado', monthlyFee: 149.9, trialDays: 15 },
        ],
      });
    if (endpoint.endsWith('/challenge'))
      return json({ challenge: 'desafio', expiresInMinutes: 15 });
    if (endpoint.endsWith('/requests')) {
      expect(req.postDataJSON()).toMatchObject({
        email,
        category: 'PADARIA',
        plan: 'PREMIUM',
        quotedMonthlyFee: 149.9,
        quotedTrialDays: 15,
        whatsappNotifications: true,
        code: '123456',
      });
      return json(
        {
          requestId: 'pedido',
          plan: 'PREMIUM',
          monthlyFee: 149.9,
          trialDays: 15,
          status,
          menuToken: 'sessao-verificada',
          expiresAt: '2099-01-01T00:00:00Z',
        },
        201,
      );
    }
    if (endpoint.endsWith('/status')) {
      expect(req.postDataJSON()).toEqual({ email, challenge: 'desafio', code: '123456' });
      return json({
        status,
        plan: 'PREMIUM',
        trialDays: 15,
        monthlyFee: 149.9,
        ...(status === 'APPROVED'
          ? { adminPath: '/padaria/admin/chave-privada', trialEndsAt: '2026-12-21T20:00:00Z' }
          : {}),
      });
    }
    return json({}, 404);
  });
  await page.goto('/ativar/restaurante?plano=PREMIUM');
  await page.getByLabel('Nome do restaurante').fill('Padaria Nova');
  await page.getByLabel('Tipo de restaurante').selectOption('PADARIA');
  await page.getByLabel('Nome do proprietário').fill('Maria Souza');
  await page.getByLabel('E-mail de acesso').fill(email);
  await page.getByLabel('WhatsApp com DDD').fill('85999990000');
  const whatsappConsent = page.getByRole('checkbox', { name: /links de acesso e os lembretes/ });
  await expect(whatsappConsent).not.toBeChecked();
  await whatsappConsent.check();
  await expect(page.getByRole('combobox', { name: 'Plano', exact: true })).toHaveValue('PREMIUM');
  await page.getByRole('button', { name: 'Receber código por e-mail' }).click();
  await page.getByLabel('Código do e-mail').fill('123456');
  await page.getByLabel('Crie sua senha').fill('Teste-Somente123!');
  await expect(page.getByText('Avançado · 15 dias úteis grátis')).toBeVisible();
  await page.getByLabel(/Concordo com as condições do teste/).check();
  await page.getByRole('button', { name: 'Solicitar teste grátis' }).click();
  await expect(page.getByRole('heading', { name: 'Solicitação recebida' })).toBeVisible();
  await expect(page.getByText(/15 dias úteis começa na aprovação/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Acessar meu painel' })).toHaveCount(0);
  expect(requests).toEqual(['challenge', 'requests']);

  await page.goto('/ativar/restaurante?acompanhar=1&collection_status=approved');
  await page.getByLabel('E-mail do cadastro').fill(email);
  await page.getByRole('button', { name: 'Receber código por e-mail' }).click();
  await page.getByLabel('Código do e-mail').fill('123456');
  await page.getByRole('button', { name: 'Consultar situação' }).click();
  await expect(page.getByRole('heading', { name: 'Solicitação recebida' })).toBeVisible();
  await expect(page.getByText(/teste grátis termina/)).toHaveCount(0);
  status = 'APPROVED';
  await page.getByRole('button', { name: 'Atualizar situação' }).click();
  await expect(page.getByRole('link', { name: 'Acessar meu painel' })).toHaveAttribute(
    'href',
    '/padaria/admin/chave-privada',
  );
  await expect(page.getByRole('button', { name: 'Pagar mensalidade' })).toHaveCount(0);
  await expect(page.getByText('21 de dezembro de 2026')).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  await page.getByRole('button', { name: 'Copiar link permanente' }).click();
  const permanentUrl = await page.getByLabel('Copie o link permanente do seu painel').inputValue();
  expect(permanentUrl).toBe(new URL('/padaria/admin/chave-privada', page.url()).href);
  expect(requests).toEqual(['challenge', 'requests', 'challenge', 'status', 'status']);

  const otherDevice = await browser.newContext();
  try {
    await otherDevice.route(isSignupApiRoute, async (route) => {
      const req = route.request();
      if (externalFont.test(req.url())) return route.abort();
      if (!['xhr', 'fetch'].includes(req.resourceType())) return route.continue();
      const endpoint = new URL(req.url()).pathname.replace(/^\/api(?=\/)/, '');
      if (endpoint === '/admin-portal/padaria/exchange') {
        expect(req.postDataJSON()).toEqual({ key: 'chave-privada', grantVersion: 2 });
        return route.fulfill({ json: { grant: 'acesso-do-aparelho', expiresInSeconds: null } });
      }
      if (endpoint === '/admin-portal/padaria/verify') {
        expect(req.postDataJSON()).toEqual({ grant: 'acesso-do-aparelho' });
        return route.fulfill({ json: { valid: true, slug: 'padaria', restaurantId: 9, expiresAt: null } });
      }
      if (endpoint === '/admin-portal/padaria/branding') return route.fulfill({ json: { restaurant: { name: 'Padaria Nova' } } });
      return route.fulfill({ status: endpoint === '/auth/refresh' ? 401 : 404, json: {} });
    });
    const login = await otherDevice.newPage();
    await login.goto(permanentUrl, { waitUntil: 'domcontentloaded' });
    await expect(login).toHaveURL(new URL('/padaria/admin', permanentUrl).href);
    await expect(login.getByLabel('Senha', { exact: true })).toBeVisible();
  } finally {
    await otherDevice.close();
  }
});

test('lê frente e verso, gera as fotos e permite trocar apenas a foto de um produto', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = 'chef@example.test';
  const image = '/marketing-vitrines/cardapios/burger.webp';
  const session = {
    menuToken: 'sessao-do-cardapio',
    expiresAt: new Date(Date.now() + 5400000).toISOString(),
  };
  const initial = {
    name: 'X-burguer',
    description: 'Pão e carne.',
    category: 'Hambúrgueres',
    price: null,
    imageId: null,
    image: null,
  };
  const custom = {
    ...initial,
    price: 27.5,
    imageId: 'foto-gerada',
  };
  const drinks = {
    name: 'Suco de manga',
    description: 'Manga batida.',
    category: 'Bebidas',
    price: 8,
    imageId: 'foto-gerada-suco',
    image: '/marketing-vitrines/cardapios/acai.webp',
  };
  let frontPhoto: string | undefined;
  const requests: string[] = [];
  await page.route(
    (url) => ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname),
    (route) => route.abort(),
  );
  await page.route(isSignupApiRoute, async (route) => {
    const req = route.request();
    if (externalFont.test(req.url())) return route.abort();
    if (!['xhr', 'fetch'].includes(req.resourceType())) return route.continue();
    const endpoint = new URL(req.url()).pathname.replace(/^\/api(?=\/)/, '');
    const json = (body: unknown, status = 200) => route.fulfill({ json: body, status });
    if (endpoint === '/auth/refresh') return json({}, 401);
    if (endpoint === '/restaurant-trials/availability')
      return json({ available: true, manualApproval: false });
    if (endpoint === '/platform/plans')
      return json({ plans: [{ code: 'BASICO', name: 'Entrada', monthlyFee: 79.9, trialDays: 7 }] });
    if (endpoint.startsWith('/restaurant-trials/')) requests.push(endpoint.split('/').at(-1)!);
    if (endpoint.endsWith('/challenge'))
      return json({ challenge: 'desafio', expiresInMinutes: 15 });
    if (endpoint.endsWith('/menu-session')) {
      expect(req.postDataJSON()).toEqual({ email, challenge: 'desafio', code: '123456' });
      return json(session);
    }
    if (endpoint.endsWith('/menu-preview')) {
      expect(req.postDataJSON()).toMatchObject({
        menuToken: session.menuToken,
        photoMode: 'menu',
        imageDataUrl: expect.stringMatching(/^data:image\//),
      });
      const pageImage: string = req.postDataJSON().imageDataUrl;
      if (!frontPhoto) {
        frontPhoto = pageImage;
        return json({ items: [initial] });
      }
      expect(pageImage).not.toEqual(frontPhoto);
      // Even during a rolling deploy, a crop from the older API must never become the product photo.
      return json({ items: [{ ...drinks, imageId: 'antigo-recorte', image }] });
    }
    if (endpoint.endsWith('/menu-image')) {
      const product = req.postDataJSON().name === drinks.name ? drinks : custom;
      expect(req.postDataJSON()).toEqual({
        menuToken: session.menuToken,
        name: product.name,
        description: product.description,
      });
      return json({ image: product.image || image, imageId: product.imageId });
    }
    if (endpoint.endsWith('/menu/upload-photo')) {
      const body = req.postDataJSON();
      expect(body).toEqual({ menuToken: session.menuToken, image: expect.stringMatching(/^data:image\/webp;base64,/) });
      return json({ imageId: 'foto-manual-suco', image: body.image });
    }
    if (endpoint.endsWith('/requests')) {
      const body = req.postDataJSON();
      expect(body).toMatchObject({
        email,
        category: 'HAMBURGUERIA',
        menuToken: session.menuToken,
        whatsappNotifications: false,
      });
      expect(body.menuItems).toEqual(
        [custom, { ...drinks, imageId: 'foto-manual-suco' }].map(({ image: _preview, ...product }) => product),
      );
      return json(
        {
          requestId: 'pedido',
          status: 'PENDING',
          plan: 'BASICO',
          monthlyFee: 79.9,
          trialDays: 7,
          ...session,
        },
        201,
      );
    }
    return json({}, 404);
  });
  await page.goto('/ativar/restaurante?modelo=pizzaria');
  const preview = page.locator('iframe[title="Prévia do cardápio"]');
  await expect(page.getByRole('link', { name: 'Ver prévia do meu cardápio' })).toBeVisible();
  await expect(preview).toHaveCount(0);
  await page.getByLabel('Nome do restaurante').fill('Brasa');
  await page.getByLabel('Tipo de restaurante').selectOption('HAMBURGUERIA');
  await expect(page.getByLabel('Tipo de restaurante')).toHaveValue('HAMBURGUERIA');
  await expect(preview).toHaveCount(0);
  await page.getByLabel('Nome do proprietário').fill('Ana Silva');
  await page.getByLabel('E-mail de acesso').fill(email);
  await page.getByLabel('WhatsApp com DDD').fill('85999990000');
  await page
    .getByLabel('Selecionar fotos')
    .setInputFiles([
      path.resolve('public/marketing-vitrines/cardapios/burger.webp'),
      path.resolve('public/marketing-vitrines/cardapios/acai.webp'),
    ]);
  expect(requests).toEqual([]);
  await page.getByRole('button', { name: 'Receber código por e-mail' }).click();
  await page.getByLabel('Código do e-mail').fill('123456');
  await page.getByRole('button', { name: 'Preparar meu cardápio' }).click();
  const first = page.getByRole('group', { name: 'Produto 1', exact: true });
  await expect(first.getByText('Foto ilustrativa gerada por IA')).toBeVisible();
  await expect(first.getByRole('textbox', { name: 'Descrição do produto' })).toHaveValue(initial.description);
  const second = page.getByRole('group', { name: 'Produto 2', exact: true });
  await expect(second.getByText('Foto ilustrativa gerada por IA')).toBeVisible();
  await expect(second.getByRole('img')).toHaveAttribute('src', drinks.image);
  await second.getByLabel('Trocar foto do produto').setInputFiles(
    path.resolve('public/marketing-vitrines/cardapios/vitamina-acai.webp'),
  );
  await expect(second.getByRole('img')).toHaveAttribute('src', /^data:image\//);
  await expect(second.getByText('Foto escolhida por você')).toBeVisible();
  await expect(first.getByText('Foto ilustrativa gerada por IA')).toBeVisible();
  await first.getByRole('spinbutton', { name: 'Preço em reais' }).fill('27.50');
  await expect(preview).toHaveCount(0);
  await page.getByLabel('Crie sua senha').fill('Teste-Somente123!');
  await page.getByLabel(/Concordo com as condições do teste/).check();
  await page.getByRole('button', { name: 'Solicitar teste grátis' }).click();
  await expect(page.getByRole('heading', { name: 'Solicitação recebida' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar abertura do sistema' })).toHaveCount(0);
  expect(requests).toEqual(['challenge', 'menu-session', 'menu-preview', 'menu-preview', 'menu-image', 'menu-image', 'upload-photo', 'requests']);
});
