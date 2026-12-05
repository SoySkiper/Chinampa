import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */

/**
 * @param {Page} page
 * @param {string} name
 */
async function boxOf(page, name) {
  const box = await page.getByTestId(`pane-${name}`).boundingBox();
  if (!box) throw new Error(`La vista "${name}" no está visible`);
  return box;
}

/**
 * Arrastra con el ratón desde el centro de `sash` hasta desplazarlo `dx`, `dy`.
 *
 * @param {Page} page
 * @param {import('@playwright/test').Locator} sash
 * @param {number} dx
 * @param {number} dy
 */
async function dragSash(page, sash, dx, dy) {
  const box = await sash.boundingBox();
  if (!box) throw new Error('El sash no está visible');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

/** @param {Page} page */
const columnSashes = (page) => page.locator('.dock-root > .dock-splitview > .dock-sash');

test.beforeEach(async ({ page }) => {
  await page.goto('/splitview.html');
  await expect(page.getByTestId('pane-lista')).toBeVisible();
});

test('las columnas ocupan todo el ancho de la ventana', async ({ page }) => {
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');
  const camaras = await boxOf(page, 'camaras');

  expect(lista.width + mapa.width + camaras.width).toBe(page.viewportSize()?.width);
});

test('arrastrar un sash cambia el ancho de las dos vistas vecinas', async ({ page }) => {
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');

  await dragSash(page, columnSashes(page).first(), 100, 0);

  expect((await boxOf(page, 'lista')).width).toBe(lista.width + 100);
  expect((await boxOf(page, 'mapa')).width).toBe(mapa.width - 100);
});

test('una vista no baja de su tamaño mínimo', async ({ page }) => {
  await dragSash(page, columnSashes(page).first(), -2000, 0);

  expect((await boxOf(page, 'lista')).width).toBe(120);
});

test('al llegar una vista a su mínimo, el arrastre encoge la siguiente', async ({ page }) => {
  const camaras = await boxOf(page, 'camaras');

  await dragSash(page, columnSashes(page).first(), 2000, 0);

  // La columna central queda en su mínimo (200) y la de cámaras en el suyo (160).
  expect((await boxOf(page, 'mapa')).width).toBe(200);
  expect((await boxOf(page, 'camaras')).width).toBe(160);
  expect(camaras.width).toBeGreaterThan(160);
});

test('el splitview anidado se arrastra en vertical', async ({ page }) => {
  const mapa = await boxOf(page, 'mapa');
  const nestedSash = page.locator('.dock-splitview-vertical > .dock-sash');

  await dragSash(page, nestedSash, 0, -50);

  expect((await boxOf(page, 'mapa')).height).toBe(mapa.height - 50);
});

test('al cambiar el tamaño de la ventana las vistas mantienen las proporciones', async ({ page }) => {
  const before = await boxOf(page, 'lista');
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('No hay viewport');

  await page.setViewportSize({ width: viewport.width / 2, height: viewport.height });

  await expect
    .poll(async () => (await boxOf(page, 'lista')).width)
    .toBeCloseTo(before.width / 2, -1);
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');
  const camaras = await boxOf(page, 'camaras');
  expect(lista.width + mapa.width + camaras.width).toBe(viewport.width / 2);
});
