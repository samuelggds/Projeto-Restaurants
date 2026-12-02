import { expect, test } from '@playwright/test';
import { COMMERCIAL_SOLUTIONS } from '../src/config/commercialSolutions';
import { commercialSolutionPath } from '../src/config/commercialSolutionHtml';

test.use({ javaScriptEnabled: false });

test('commercial pages are navigable and readable without JavaScript', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const solution of COMMERCIAL_SOLUTIONS) {
    const path = commercialSolutionPath(solution.slug);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(solution.title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.gastronexa.com.br' + path,
    );
    await expect(page.getByRole('link', { name: 'Solicitar teste grátis' }).first()).toHaveAttribute(
      'href',
      '/ativar/restaurante',
    );
    await expect(page.getByRole('link', { name: 'Ver demonstração' })).toHaveAttribute(
      'href',
      solution.demo,
    );
    const image = page.locator('.preview img');
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  }
});

test('sitemap exposes each commercial URL', async ({ request }) => {
  const response = await request.get('/sitemap.xml');
  expect(response.ok()).toBe(true);
  const xml = await response.text();
  for (const solution of COMMERCIAL_SOLUTIONS) {
    expect(xml).toContain(
      '<loc>https://www.gastronexa.com.br' + commercialSolutionPath(solution.slug) + '</loc>',
    );
  }
});
