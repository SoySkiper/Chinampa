import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  cellBox,
  cells,
  dragSash,
  focusGroup,
  openPlayground,
  savedLayout,
} from './helpers.js';

/** @typedef {import('@playwright/test').Page} Page */

/** Sash entre la lista y la columna central. @param {Page} page */
const firstColumnSash = (page) => page.locator('.dock-sash-horizontal').first();

test.beforeEach(async ({ page }) => {
  await openPlayground(page);
});

test('los grupos ocupan todo el dock, sin huecos', async ({ page }) => {
  const dock = await page.locator('.dock-root').boundingBox();
  const lista = await cellBox(page, 'lista');
  const mapa = await cellBox(page, 'mapa');
  const detalle = await cellBox(page, 'detalle');
  const camaras = await cellBox(page, 'camaras');

  expect(lista.width + mapa.width + camaras.width).toBe(dock?.width);
  expect(mapa.height + detalle.height).toBe(dock?.height);
  expect(detalle.y).toBe(mapa.y + mapa.height);
});

test('arrastrar un sash cambia los dos grupos vecinos y guarda los píxeles en el modelo', async ({ page }) => {
  const lista = await cellBox(page, 'lista');
  const mapa = await cellBox(page, 'mapa');
  const camaras = await cellBox(page, 'camaras');

  await dragSash(page, firstColumnSash(page), 100, 0);

  expect((await cellBox(page, 'lista')).width).toBe(lista.width + 100);
  expect((await cellBox(page, 'mapa')).width).toBe(mapa.width - 100);
  expect((await cellBox(page, 'detalle')).width).toBe(mapa.width - 100);
  expect((await savedLayout(page)).root.sizes).toEqual([lista.width + 100, mapa.width - 100, camaras.width]);
});

test('un grupo no baja de su tamaño mínimo', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), -2000, 0);

  expect((await cellBox(page, 'lista')).width).toBe(100);
});

test('al llegar un grupo a su mínimo, el arrastre encoge el siguiente', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), 2000, 0);

  expect((await cellBox(page, 'mapa')).width).toBe(100);
  expect((await cellBox(page, 'camaras')).width).toBe(100);
});

test('el sash de una rama anidada se arrastra en vertical', async ({ page }) => {
  const mapa = await cellBox(page, 'mapa');
  const detalle = await cellBox(page, 'detalle');
  const lista = await cellBox(page, 'lista');

  await dragSash(page, page.locator('.dock-sash-vertical'), 0, -50);

  expect((await cellBox(page, 'mapa')).height).toBe(mapa.height - 50);
  expect((await cellBox(page, 'detalle')).height).toBe(detalle.height + 50);
  expect(await cellBox(page, 'lista')).toEqual(lista);
});

test('pulsar en un grupo le da el foco', async ({ page }) => {
  await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'lista');

  const detalle = await boxOf(body(page, 'detalle'));
  await page.mouse.click(detalle.x + detalle.width / 2, detalle.y + detalle.height / 2);

  await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'detalle');
  await expect(page.getByTestId('status')).toHaveText('4 grupos · activo: detalle');
});

test('dividir a la derecha parte en dos el hueco del grupo activo', async ({ page }) => {
  const mapa = await cellBox(page, 'mapa');
  await focusGroup(page, 'mapa');

  await page.getByTestId('add-right').click();

  await expect(cells(page)).toHaveCount(5);
  const added = page.locator('.dock-grid-cell-active');
  await expect(added).not.toHaveAttribute('data-group-id', 'mapa');
  const addedBox = await added.boundingBox();
  const shrunk = await cellBox(page, 'mapa');
  expect(shrunk.width + (addedBox?.width ?? 0)).toBe(mapa.width);
  expect(addedBox?.x).toBe(shrunk.x + shrunk.width);
  expect(addedBox?.height).toBe(mapa.height);
});

test('cerrar un grupo reparte su hueco entre los que quedan', async ({ page }) => {
  const mapa = await cellBox(page, 'mapa');
  const detalle = await cellBox(page, 'detalle');
  await focusGroup(page, 'detalle');

  await page.getByTestId('close-group').click();

  await expect(cells(page)).toHaveCount(3);
  expect((await cellBox(page, 'mapa')).height).toBe(mapa.height + detalle.height);
});

test('mover un grupo no recarga su iframe ni cambia su celda', async ({ page }) => {
  const frame = await cameraFrame(page, 'p-camara');
  await frame.evaluate('window.marca = "intacto"');
  await page.evaluate('document.querySelector(\'[data-group-id="camaras"]\').marca = "misma celda"');
  await focusGroup(page, 'camaras');

  await page.getByTestId('move-bottom').click();

  // El grupo ha pasado de ser la columna derecha a ocupar todo el borde inferior.
  const dock = await page.locator('.dock-root').boundingBox();
  const camaras = await cellBox(page, 'camaras');
  expect(camaras.x).toBe(0);
  expect(camaras.width).toBe(dock?.width);
  expect(camaras.y + camaras.height).toBe((dock?.y ?? 0) + (dock?.height ?? 0));

  expect(await frame.evaluate('window.marca')).toBe('intacto');
  expect(await page.evaluate('document.querySelector(\'[data-group-id="camaras"]\').marca')).toBe('misma celda');
});

test('al cambiar el tamaño de la ventana se mantienen las proporciones y el modelo no cambia', async ({ page }) => {
  const before = await cellBox(page, 'lista');
  const layout = await savedLayout(page);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('No hay viewport');

  await page.setViewportSize({ width: viewport.width / 2, height: viewport.height });

  await expect.poll(async () => (await cellBox(page, 'lista')).width).toBeCloseTo(before.width / 2, -1);
  const lista = await cellBox(page, 'lista');
  const mapa = await cellBox(page, 'mapa');
  const camaras = await cellBox(page, 'camaras');
  expect(lista.width + mapa.width + camaras.width).toBe(viewport.width / 2);
  expect(await savedLayout(page)).toEqual(layout);
});

test('el mosaico 2×2 reparte el dock en cuatro partes iguales', async ({ page }) => {
  await page.getByTestId('mosaic').click();

  await expect(cells(page)).toHaveCount(4);
  const dock = await page.locator('.dock-root').boundingBox();
  if (!dock) throw new Error('No hay dock');
  // Con un alto impar, una fila mide un píxel más que la otra.
  for (const number of [1, 2, 3, 4]) {
    const box = await cellBox(page, `cam-${number}`);
    expect(Math.abs(box.width - dock.width / 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.height - dock.height / 2)).toBeLessThanOrEqual(0.5);
  }
  const first = await cellBox(page, 'cam-1');
  const last = await cellBox(page, 'cam-4');
  expect(first.width + last.width).toBe(dock.width);
  expect(first.height + last.height).toBe(dock.height);
});

test('guardar y restaurar devuelve el layout que había', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), 100, 0);
  const lista = await cellBox(page, 'lista');
  const detalle = await cellBox(page, 'detalle');
  await page.getByTestId('save').click();

  await page.getByTestId('mosaic').click();
  await expect(cell(page, 'lista')).toHaveCount(0);
  await page.getByTestId('restore').click();

  await expect(cells(page)).toHaveCount(4);
  expect(await cellBox(page, 'lista')).toEqual(lista);
  expect(await cellBox(page, 'detalle')).toEqual(detalle);
});

test('un grupo con ancho fijo no cambia al arrastrar su sash ni al cambiar el tamaño de la ventana', async ({ page }) => {
  await focusGroup(page, 'lista');
  await page.getByTestId('fixed').check();

  await expect(firstColumnSash(page)).toHaveClass(/dock-sash-disabled/);
  expect((await cellBox(page, 'lista')).width).toBe(240);

  await dragSash(page, firstColumnSash(page), 100, 0);
  expect((await cellBox(page, 'lista')).width).toBe(240);

  await page.setViewportSize({ width: 900, height: 600 });
  await expect(async () => {
    const dock = await boxOf(page.locator('.dock-root'));
    const widths = await Promise.all(['lista', 'mapa', 'camaras'].map(async (id) => (await cellBox(page, id)).width));
    expect(widths[0]).toBe(240);
    expect(widths[0] + widths[1] + widths[2]).toBe(dock.width);
  }).toPass({ timeout: 2000 });

  // Pulsar sobre un sash que no se mueve le da el foco al grupo de debajo, y
  // la casilla refleja el grupo activo.
  await focusGroup(page, 'lista');
  await expect(page.getByTestId('fixed')).toBeChecked();

  // Sin el límite, el grupo vuelve a repartirse el ancho y su sash se mueve.
  await page.getByTestId('fixed').uncheck();
  await expect(firstColumnSash(page)).not.toHaveClass(/dock-sash-disabled/);
  const free = await cellBox(page, 'lista');
  await dragSash(page, firstColumnSash(page), 60, 0);
  expect((await cellBox(page, 'lista')).width).toBe(free.width + 60);
});

test('con el dock bloqueado los sashes no se arrastran', async ({ page }) => {
  const lista = await cellBox(page, 'lista');
  await page.getByTestId('lock').check();

  await expect(page.locator('.dock-sash-disabled')).toHaveCount(3);
  const sash = await firstColumnSash(page).boundingBox();
  if (!sash) throw new Error('El sash no está visible');
  await page.mouse.move(sash.x + sash.width / 2, sash.y + sash.height / 2);
  await page.mouse.down();
  await page.mouse.move(sash.x + 100, sash.y + sash.height / 2, { steps: 5 });
  await page.mouse.up();

  expect((await cellBox(page, 'lista')).width).toBe(lista.width);
});
