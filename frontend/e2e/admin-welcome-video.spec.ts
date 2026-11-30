import { expect, test } from '@playwright/test';
import { mockAdminVisuals } from './helpers/adminVisualFixtures';

test('dono vê a apresentação no primeiro acesso e pode assisti-la novamente no painel', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdminVisuals(page);
  let claimed = false;
  await page.route('**/auth/admin-welcome/claim', async (route) => {
    expect(route.request().method()).toBe('POST');
    const showOnboarding = !claimed;
    claimed = true;
    await route.fulfill({ json: { showOnboarding } });
  });
  await page.goto('/admin');

  const presentation = page.getByRole('dialog', { name: 'Conheça seu painel' });
  const reopen = page.getByRole('button', { name: 'Assistir à apresentação' });
  await expect(presentation).toBeVisible();
  const video = presentation.locator('video');
  await expect(video).toBeVisible();
  const source = await video.evaluate((element) => {
    const player = element as HTMLVideoElement;
    return player.currentSrc || player.src || player.querySelector('source')?.src;
  });
  expect(source && new URL(source).pathname).toBe('/tutoriais/painel-administrativo.mp4');
  const media = await request.get('/tutoriais/painel-administrativo.mp4', {
    headers: { Range: 'bytes=0-31' },
  });
  expect(media.ok()).toBe(true);
  expect(media.headers()['content-type']).toContain('video/mp4');
  expect((await media.body()).toString('ascii', 4, 8)).toBe('ftyp');

  await presentation.getByRole('button', { name: 'Fechar apresentação' }).click();
  await expect(presentation).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 850 });
  await Promise.all([page.waitForResponse('**/auth/admin-welcome/claim'), page.reload()]);
  await expect(presentation).toBeHidden();
  await page.getByRole('button', { name: 'Central de ajuda', exact: true }).first().click();
  await reopen.click();
  await expect(presentation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(presentation).toBeHidden();
});
