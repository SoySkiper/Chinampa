import { expect, test } from '@playwright/test';

test('el playground monta un dock que llena la ventana por debajo de la barra', async ({ page }) => {
  await page.goto('/');

  const root = page.locator('.dock-root');
  await expect(root).toBeVisible();

  // Si el CSS del tema no se carga, el elemento raíz queda con altura 0.
  const box = await root.boundingBox();
  const toolbar = await page.locator('.demo-toolbar').boundingBox();
  const viewport = page.viewportSize();
  if (!box || !toolbar || !viewport) throw new Error('Falta el dock, la barra o el viewport');

  expect(box.width).toBe(viewport.width);
  expect(box.y).toBe(toolbar.height);
  expect(box.y + box.height).toBe(viewport.height);
});
