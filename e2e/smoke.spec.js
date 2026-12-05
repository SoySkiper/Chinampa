import { expect, test } from '@playwright/test';

test('el playground monta un dock que ocupa toda la ventana', async ({ page }) => {
  await page.goto('/');

  const root = page.locator('.dock-root');
  await expect(root).toBeVisible();

  // Si el CSS del tema no se carga, el elemento raíz queda con altura 0.
  const box = await root.boundingBox();
  const viewport = page.viewportSize();
  expect(box?.width).toBe(viewport?.width);
  expect(box?.height).toBe(viewport?.height);
});
