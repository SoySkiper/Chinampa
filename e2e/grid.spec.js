import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

/**
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
async function boxOf(page, id) {
  const box = await page.getByTestId(`group-${id}`).boundingBox();
  if (!box) throw new Error(`El grupo "${id}" no está visible`);
  return box;
}

/**
 * Arrastra con el ratón desde el centro de `sash` hasta desplazarlo `dx`, `dy`.
 *
 * @param {Page} page
 * @param {Locator} sash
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

/**
 * El layout tal y como lo guarda el modelo.
 *
 * @param {Page} page
 * @returns {Promise<any>}
 */
const savedLayout = (page) => page.evaluate('window.chinampa.model.toJSON()');

/**
 * Da el foco a un grupo pulsando en su tira de pestañas, sobre la etiqueta
 * del tamaño: queda lejos de los bordes, donde están los sashes.
 *
 * @param {Page} page
 * @param {string} id
 */
const focusGroup = (page, id) => page.getByTestId(`group-${id}`).locator('.demo-size').click();

/** @param {Page} page */
const cells = (page) => page.locator('.dock-grid-cell');

/** Sash entre la lista y la columna central. @param {Page} page */
const firstColumnSash = (page) => page.locator('.dock-sash-horizontal').first();

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('group-lista')).toBeVisible();
});

test('los grupos ocupan todo el dock, sin huecos', async ({ page }) => {
  const dock = await page.locator('.dock-root').boundingBox();
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');
  const detalle = await boxOf(page, 'detalle');
  const camaras = await boxOf(page, 'camaras');

  expect(lista.width + mapa.width + camaras.width).toBe(dock?.width);
  expect(mapa.height + detalle.height).toBe(dock?.height);
  expect(detalle.y).toBe(mapa.y + mapa.height);
});

test('arrastrar un sash cambia los dos grupos vecinos y guarda los píxeles en el modelo', async ({ page }) => {
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');
  const camaras = await boxOf(page, 'camaras');

  await dragSash(page, firstColumnSash(page), 100, 0);

  expect((await boxOf(page, 'lista')).width).toBe(lista.width + 100);
  expect((await boxOf(page, 'mapa')).width).toBe(mapa.width - 100);
  expect((await boxOf(page, 'detalle')).width).toBe(mapa.width - 100);
  expect((await savedLayout(page)).root.sizes).toEqual([lista.width + 100, mapa.width - 100, camaras.width]);
});

test('un grupo no baja de su tamaño mínimo', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), -2000, 0);

  expect((await boxOf(page, 'lista')).width).toBe(120);
});

test('al llegar un grupo a su mínimo, el arrastre encoge el siguiente', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), 2000, 0);

  expect((await boxOf(page, 'mapa')).width).toBe(120);
  expect((await boxOf(page, 'camaras')).width).toBe(120);
});

test('el sash de una rama anidada se arrastra en vertical', async ({ page }) => {
  const mapa = await boxOf(page, 'mapa');
  const detalle = await boxOf(page, 'detalle');
  const lista = await boxOf(page, 'lista');

  await dragSash(page, page.locator('.dock-sash-vertical'), 0, -50);

  expect((await boxOf(page, 'mapa')).height).toBe(mapa.height - 50);
  expect((await boxOf(page, 'detalle')).height).toBe(detalle.height + 50);
  expect(await boxOf(page, 'lista')).toEqual(lista);
});

test('pulsar en un grupo le da el foco', async ({ page }) => {
  await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'lista');

  await page.getByTestId('group-detalle').locator('.demo-body').click();

  await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'detalle');
  await expect(page.getByTestId('status')).toHaveText('4 grupos · activo: detalle');
});

test('dividir a la derecha parte en dos el hueco del grupo activo', async ({ page }) => {
  const mapa = await boxOf(page, 'mapa');
  await focusGroup(page, 'mapa');

  await page.getByTestId('add-right').click();

  await expect(cells(page)).toHaveCount(5);
  const added = page.locator('.dock-grid-cell-active');
  await expect(added).not.toHaveAttribute('data-group-id', 'mapa');
  const addedBox = await added.boundingBox();
  const shrunk = await boxOf(page, 'mapa');
  expect(shrunk.width + (addedBox?.width ?? 0)).toBe(mapa.width);
  expect(addedBox?.x).toBe(shrunk.x + shrunk.width);
  expect(addedBox?.height).toBe(mapa.height);
});

test('cerrar un grupo reparte su hueco entre los que quedan', async ({ page }) => {
  const mapa = await boxOf(page, 'mapa');
  const detalle = await boxOf(page, 'detalle');
  await focusGroup(page, 'detalle');

  await page.getByTestId('close-group').click();

  await expect(cells(page)).toHaveCount(3);
  expect((await boxOf(page, 'mapa')).height).toBe(mapa.height + detalle.height);
});

test('mover un grupo no recarga su iframe ni cambia su celda', async ({ page }) => {
  const iframe = await page.getByTestId('group-camaras').locator('iframe').elementHandle();
  const frame = await iframe?.contentFrame();
  if (!frame) throw new Error('El grupo de cámaras no tiene iframe');
  // Espera al documento de `srcdoc`: antes de él hay un `about:blank` vacío.
  await frame.waitForSelector('#loaded');
  await frame.evaluate('window.marca = "intacto"');
  await page.evaluate('document.querySelector(\'[data-group-id="camaras"]\').marca = "misma celda"');
  await focusGroup(page, 'camaras');

  await page.getByTestId('move-bottom').click();

  // El grupo ha pasado de ser la columna derecha a ocupar todo el borde inferior.
  const dock = await page.locator('.dock-root').boundingBox();
  const camaras = await boxOf(page, 'camaras');
  expect(camaras.x).toBe(0);
  expect(camaras.width).toBe(dock?.width);
  expect(camaras.y + camaras.height).toBe((dock?.y ?? 0) + (dock?.height ?? 0));

  expect(await frame.evaluate('window.marca')).toBe('intacto');
  expect(await page.evaluate('document.querySelector(\'[data-group-id="camaras"]\').marca')).toBe('misma celda');
});

test('al cambiar el tamaño de la ventana se mantienen las proporciones y el modelo no cambia', async ({ page }) => {
  const before = await boxOf(page, 'lista');
  const layout = await savedLayout(page);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('No hay viewport');

  await page.setViewportSize({ width: viewport.width / 2, height: viewport.height });

  await expect.poll(async () => (await boxOf(page, 'lista')).width).toBeCloseTo(before.width / 2, -1);
  const lista = await boxOf(page, 'lista');
  const mapa = await boxOf(page, 'mapa');
  const camaras = await boxOf(page, 'camaras');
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
    const box = await boxOf(page, `cam-${number}`);
    expect(Math.abs(box.width - dock.width / 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.height - dock.height / 2)).toBeLessThanOrEqual(0.5);
  }
  const first = await boxOf(page, 'cam-1');
  const last = await boxOf(page, 'cam-4');
  expect(first.width + last.width).toBe(dock.width);
  expect(first.height + last.height).toBe(dock.height);
});

test('guardar y restaurar devuelve el layout que había', async ({ page }) => {
  await dragSash(page, firstColumnSash(page), 100, 0);
  const lista = await boxOf(page, 'lista');
  const detalle = await boxOf(page, 'detalle');
  await page.getByTestId('save').click();

  await page.getByTestId('mosaic').click();
  await expect(page.getByTestId('group-lista')).toHaveCount(0);
  await page.getByTestId('restore').click();

  await expect(cells(page)).toHaveCount(4);
  expect(await boxOf(page, 'lista')).toEqual(lista);
  expect(await boxOf(page, 'detalle')).toEqual(detalle);
});

test('con el grid bloqueado los sashes no se arrastran', async ({ page }) => {
  const lista = await boxOf(page, 'lista');
  await page.getByTestId('lock').check();

  await expect(page.locator('.dock-sash-disabled')).toHaveCount(3);
  const sash = await firstColumnSash(page).boundingBox();
  if (!sash) throw new Error('El sash no está visible');
  await page.mouse.move(sash.x + sash.width / 2, sash.y + sash.height / 2);
  await page.mouse.down();
  await page.mouse.move(sash.x + 100, sash.y + sash.height / 2, { steps: 5 });
  await page.mouse.up();

  expect((await boxOf(page, 'lista')).width).toBe(lista.width);
});
