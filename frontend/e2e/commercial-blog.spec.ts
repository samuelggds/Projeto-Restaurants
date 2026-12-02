import { expect, test } from '@playwright/test';
import { BLOG_ARTICLES, BLOG_PATH, BLOG_TITLE, blogArticlePath } from '../src/config/commercialBlog';

test.use({ javaScriptEnabled: false });

test('blog guides are readable on mobile and linked to the commercial solutions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const index = await page.goto(BLOG_PATH);
  expect(index?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(BLOG_TITLE);
  for (const article of BLOG_ARTICLES) {
    await page.getByRole('link', { name: article.title, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(article.title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.gastronexa.com.br' + blogArticlePath(article.slug),
    );
    await expect(page.locator('.blog-copy a[href="/solucoes/' + article.solutionSlug + '"]')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Solicitar teste grátis' }).first()).toHaveAttribute(
      'href',
      '/ativar/restaurante',
    );
    await expect.poll(() => page.locator('.blog-figure img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await page.getByRole('link', { name: 'Todos os guias' }).click();
  }
});

test('sitemap contains all blog URLs and unknown blog guides return 404', async ({ request }) => {
  const response = await request.get('/sitemap.xml');
  expect(response.ok()).toBe(true);
  const xml = await response.text();
  for (const path of [BLOG_PATH, ...BLOG_ARTICLES.map((article) => blogArticlePath(article.slug))]) {
    expect(xml).toContain('<loc>https://www.gastronexa.com.br' + path + '</loc>');
  }
  expect((await request.get(BLOG_PATH + '/unknown')).status()).toBe(404);
});
