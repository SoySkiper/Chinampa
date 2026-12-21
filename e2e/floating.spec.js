import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  dragSash,
  dragTo,
  dropOverlay,
  expectPanelsAligned,
  focusGroup,
  openPlayground,
  panel,
  pointIn,
  savedLayout,
  tab,
  tabTitles,
} from './helpers.js';

/** @typedef {import('@playwright/test').Page} Page */

test.beforeEach(async ({ page }) => {
  await openPlayground(page);
});

/** Marcos de las ventanas flotantes. @param {Page} page */
const frames = (page) => page.locator('.dock-window');

/**
 * Marco de la ventana en la que está un grupo.
 *
 * @param {Page} page
 * @param {string} groupId
 */
const frameOf = (page, groupId) => frames(page).filter({ has: cell(page, groupId) });

/**
 * Saca un grupo a una ventana con el botón «Flotar».
 *
 * @param {Page} page
 * @param {string} groupId
 */
async function float(page, groupId) {
  await focusGroup(page, groupId);
  await page.getByTestId('float').click();
  await expect(frameOf(page, groupId)).toBeVisible();
}

/**
 * Punto libre de la cabecera de un grupo: el final de su tira de pestañas.
 *
 * @param {Page} page
 * @param {string} groupId
 */
async function headerPoint(page, groupId) {
  const strip = await boxOf(cell(page, groupId).locator('.dock-tabs'));
  return { x: strip.x + strip.width - 20, y: strip.y + strip.height / 2 };
}

/**
 * Ids de los grupos raíz de las ventanas, de la de más abajo a la de más arriba.
 *
 * @param {Page} page
 * @returns {Promise<string[]>}
 */
const windowOrder = (page) => page.evaluate('window.chinampa.dock.windows.map((item) => item.root.id)');

/**
 * Elementos que hay bajo una rejilla de puntos de la ventana de un grupo y
 * que no son ni de ella ni del contenido de sus paneles.
 *
 * @param {Page} page
 * @param {string} groupId
 */
const strangersOver = (page, groupId) =>
  page.evaluate((id) => {
    const cell = document.querySelector(`.dock-grid-cell[data-group-id="${id}"]`);
    const frame = cell?.closest('.dock-window');
    if (!frame) return ['sin ventana'];

    const own = new Set([...frame.querySelectorAll('.dock-tab')].map((element) => element.getAttribute('data-panel-id')));
    const { x, y, width, height } = frame.getBoundingClientRect();
    /** @type {string[]} */
    const strangers = [];
    for (let i = 1; i < 10; i += 1) {
      for (let j = 1; j < 10; j += 1) {
        const element = document.elementFromPoint(x + (width * i) / 10, y + (height * j) / 10);
        const content = element?.closest('.dock-panel');
        const mine = element && (frame.contains(element) || (content && own.has(content.getAttribute('data-panel-id'))));
        if (!mine) strangers.push(element ? `${element.tagName}.${element.className}` : 'nada');
      }
    }
    return strangers;
  }, groupId);

test.describe('ventanas flotantes', () => {
  test('«Flotar» saca el grupo activo a una ventana, sin recargar su iframe ni cambiarlo de sitio en el DOM', async ({
    page,
  }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await page.evaluate('document.querySelector(\'[data-panel-id="p-camara"]\').marca = "mismo nodo"');

    await float(page, 'camaras');

    await expect(frames(page)).toHaveCount(1);
    await expect(page.getByTestId('status')).toHaveText('4 grupos · 1 ventana · activo: camaras');
    await expectPanelsAligned(page);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    expect(await page.evaluate('document.querySelector(\'.dock-panel[data-panel-id="p-camara"]\').marca')).toBe(
      'mismo nodo',
    );
  });

  test('la ventana tapa el layout: nada de lo que tiene debajo asoma ni recibe el puntero', async ({ page }) => {
    await float(page, 'mapa');

    // Debajo quedan otros grupos, el contenido de sus paneles y un sash.
    expect(await strangersOver(page, 'mapa')).toEqual([]);

    const box = await boxOf(panel(page, 'p-mapa'));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('status')).toHaveText('4 grupos · 1 ventana · activo: mapa');
  });

  test('se pinta entera dentro del dock aunque el dock encoja, y recupera su sitio cuando vuelve a crecer', async ({
    page,
  }) => {
    await float(page, 'mapa');
    await page.evaluate('window.chinampa.dock.updateWindow(window.chinampa.dock.windows[0].id, { x: 700, y: 300 })');
    const before = await boxOf(frameOf(page, 'mapa'));

    await page.setViewportSize({ width: 600, height: 400 });
    await expect(async () => {
      const dock = await boxOf(page.locator('.dock-root'));
      const box = await boxOf(frameOf(page, 'mapa'));
      expect(box.x + box.width).toBeLessThanOrEqual(dock.x + dock.width);
      expect(box.y + box.height).toBeLessThanOrEqual(dock.y + dock.height);
      expect(box.x).toBeLessThan(before.x);
    }).toPass({ timeout: 2000 });
    await expectPanelsAligned(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(async () => {
      expect(await boxOf(frameOf(page, 'mapa'))).toEqual(before);
    }).toPass({ timeout: 2000 });
    await expectPanelsAligned(page);
  });

  test('se guarda y se restaura con sus ventanas', async ({ page }) => {
    await float(page, 'mapa');
    const before = await boxOf(frameOf(page, 'mapa'));
    expect((await savedLayout(page)).windows).toHaveLength(1);

    await page.getByTestId('save').click();
    await page.getByTestId('reset').click();
    await expect(frames(page)).toHaveCount(0);

    await page.getByTestId('restore').click();
    await expect(frames(page)).toHaveCount(1);
    expect(await boxOf(frameOf(page, 'mapa'))).toEqual(before);
    await expectPanelsAligned(page);
  });
});

test.describe('mover y cambiar el tamaño', () => {
  test('arrastrar la cabecera de una ventana la mueve, con su contenido', async ({ page }) => {
    await float(page, 'detalle');
    const before = await boxOf(frameOf(page, 'detalle'));
    const from = await headerPoint(page, 'detalle');

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y + 80, { steps: 6 });
    // Se mueve mientras se arrastra, y lo que se arrastra es la ventana.
    await expect(page.locator('.dock-drag-ghost')).toHaveCount(0);
    expect(await boxOf(frameOf(page, 'detalle'))).toEqual({ ...before, x: before.x + 120, y: before.y + 80 });
    await page.mouse.up();

    expect(await boxOf(frameOf(page, 'detalle'))).toEqual({ ...before, x: before.x + 120, y: before.y + 80 });
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expectPanelsAligned(page);
  });

  test('una ventana con varios grupos lleva una barra: la barra la mueve, y cada cabecera arrastra su grupo', async ({
    page,
  }) => {
    await float(page, 'mapa');
    const frame = frameOf(page, 'mapa');
    const bar = frame.locator('.dock-window-bar');
    await expect(bar).toBeHidden();

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa')), 0.9, 0.5));

    await expect(frame.locator('.dock-grid-cell')).toHaveCount(2);
    await expect(bar).toBeVisible();
    const before = await boxOf(frame);
    // La barra ocupa su sitio arriba, y los grupos, el resto.
    expect((await boxOf(cell(page, 'mapa'))).y).toBe(before.y + 20);
    expect((await boxOf(cell(page, 'mapa'))).height).toBe(before.height - 20);
    await expectPanelsAligned(page);

    const from = pointIn(await boxOf(bar));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 40, { steps: 6 });
    await expect(page.locator('.dock-drag-ghost')).toHaveCount(0);
    await page.mouse.up();

    expect(await boxOf(frame)).toEqual({ ...before, x: before.x + 60, y: before.y + 40 });
    await expectPanelsAligned(page);

    // La cabecera de uno de sus grupos ya no mueve la ventana: arrastra el grupo.
    const header = await headerPoint(page, 'mapa');
    await page.mouse.move(header.x, header.y);
    await page.mouse.down();
    await page.mouse.move(header.x + 30, header.y + 60, { steps: 6 });
    await expect(page.locator('.dock-drag-ghost')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await boxOf(frame)).toEqual({ ...before, x: before.x + 60, y: before.y + 40 });
  });

  test('no se puede sacar del dock', async ({ page }) => {
    await float(page, 'detalle');
    const dock = await boxOf(page.locator('.dock-root'));
    const before = await boxOf(frameOf(page, 'detalle'));
    const from = await headerPoint(page, 'detalle');

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 600, from.y - 600, { steps: 6 });
    await page.mouse.up();

    expect(await boxOf(frameOf(page, 'detalle'))).toEqual({ ...before, x: dock.x, y: dock.y });
    await expectPanelsAligned(page);
  });

  test('una ventana se mueve por encima de un iframe sin soltarse', async ({ page }) => {
    await float(page, 'detalle');
    const before = await boxOf(frameOf(page, 'detalle'));
    const from = await headerPoint(page, 'detalle');
    const over = pointIn(await boxOf(panel(page, 'p-camara')));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(over.x, over.y, { steps: 10 });
    await page.mouse.move(over.x - 40, over.y, { steps: 4 });
    await page.mouse.up();

    const after = await boxOf(frameOf(page, 'detalle'));
    expect(after.x - before.x).toBe(over.x - 40 - from.x);
    await expectPanelsAligned(page);
  });

  test('las asas de sus bordes y sus esquinas le cambian el tamaño', async ({ page }) => {
    await float(page, 'detalle');
    const frame = frameOf(page, 'detalle');
    const before = await boxOf(frame);

    await dragSash(page, frame.locator('.dock-window-resize-se'), 60, 40);
    expect(await boxOf(frame)).toEqual({ ...before, width: before.width + 60, height: before.height + 40 });

    await dragSash(page, frame.locator('.dock-window-resize-w'), -20, 0);
    expect(await boxOf(frame)).toEqual({
      x: before.x - 20,
      y: before.y,
      width: before.width + 80,
      height: before.height + 40,
    });
    await expectPanelsAligned(page);
  });

  test('una ventana no se hace más pequeña que el mínimo de sus grupos', async ({ page }) => {
    await float(page, 'detalle');
    const frame = frameOf(page, 'detalle');
    const before = await boxOf(frame);

    await dragSash(page, frame.locator('.dock-window-resize-se'), -900, -900);

    expect(await boxOf(frame)).toEqual({ ...before, width: 100, height: 80 });
    await expectPanelsAligned(page);
  });

  test('con el dock bloqueado, las asas desaparecen', async ({ page }) => {
    await float(page, 'detalle');
    const handle = frameOf(page, 'detalle').locator('.dock-window-resize-se');
    await expect(handle).toBeVisible();

    await page.getByTestId('lock').check();

    await expect(handle).toBeHidden();
  });

  test('pulsar una ventana la pone encima de las demás', async ({ page }) => {
    await float(page, 'mapa');
    await float(page, 'detalle');
    expect(await windowOrder(page)).toEqual(['mapa', 'detalle']);
    expect(await strangersOver(page, 'detalle')).toEqual([]);

    // La de abajo asoma por arriba y por la izquierda de la que la tapa.
    const below = await boxOf(frameOf(page, 'mapa'));
    await page.mouse.click(below.x + 12, below.y + below.height / 2);

    expect(await windowOrder(page)).toEqual(['detalle', 'mapa']);
    expect(await strangersOver(page, 'mapa')).toEqual([]);
  });
});

test.describe('arrastrar y soltar con ventanas', () => {
  test('una pestaña se puede soltar dentro de una ventana', async ({ page }) => {
    await float(page, 'mapa');

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))));

    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
    await expect(frameOf(page, 'mapa').locator('.dock-tab')).toHaveCount(2);
    await expectPanelsAligned(page);
  });

  test('a un lado de su grupo, la parte, y el sash de dentro reparte su espacio', async ({ page }) => {
    await float(page, 'mapa');
    const frame = frameOf(page, 'mapa');
    const before = await boxOf(frame);

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa')), 0.9, 0.5));

    await expect(frame.locator('.dock-grid-cell')).toHaveCount(2);
    expect(await boxOf(frame)).toEqual(before);
    const left = await boxOf(cell(page, 'mapa'));
    expect(left.width).toBe(before.width / 2);

    await dragSash(page, frame.locator('.dock-sash'), 40, 0);

    expect((await boxOf(cell(page, 'mapa'))).width).toBe(left.width + 40);
    await expectPanelsAligned(page);
  });

  test('con Mayús, una pestaña cae en una ventana nueva, bajo el puntero', async ({ page }) => {
    const dock = await boxOf(page.locator('.dock-root'));
    const target = { x: dock.x + 500, y: dock.y + 200 };

    await page.keyboard.down('Shift');
    await dragTo(page, tab(page, 'p-eventos'), target, { drop: false });
    // Lo que se enseña es la ventana que se abriría, y va con el puntero.
    await expect(dropOverlay(page)).toHaveClass(/dock-drop-overlay-free/);
    expect(await boxOf(dropOverlay(page))).toEqual({ x: target.x - 60, y: target.y - 16, width: 400, height: 300 });
    await page.mouse.up();
    await page.keyboard.up('Shift');

    await expect(frames(page)).toHaveCount(1);
    expect(await boxOf(frames(page))).toEqual({ x: target.x - 60, y: target.y - 16, width: 400, height: 300 });
    await expect(frames(page).locator('.dock-tab-title')).toHaveText(['Eventos']);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    await expectPanelsAligned(page);
  });

  test('sin Mayús, la misma pestaña se acopla como siempre', async ({ page }) => {
    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))));

    await expect(frames(page)).toHaveCount(0);
    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
  });

  test('con Mayús, la cabecera de una ventana arrastra su grupo y lo vuelve a acoplar', async ({ page }) => {
    await float(page, 'detalle');
    const from = await headerPoint(page, 'detalle');
    const target = pointIn(await boxOf(body(page, 'lista')), 0.5, 0.9);

    await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await expect(page.locator('.dock-drag-ghost')).toHaveText('Detalle +1');
    await page.mouse.up();
    await page.keyboard.up('Shift');

    await expect(frames(page)).toHaveCount(0);
    const lista = await boxOf(cell(page, 'lista'));
    const detalle = await boxOf(cell(page, 'detalle'));
    expect(detalle.x).toBe(lista.x);
    expect(detalle.y).toBe(lista.y + lista.height);
    await expectPanelsAligned(page);
  });

  test('una ventana se puede acoplar en el sitio que ella misma tapa', async ({ page }) => {
    await float(page, 'detalle');
    // La ventana recién abierta queda sobre la lista.
    const target = pointIn(await boxOf(frameOf(page, 'detalle')), 0.3, 0.6);

    await dragTo(page, tab(page, 'p-eventos'), { x: target.x + 1, y: target.y }, { drop: false });
    await page.mouse.up();

    // Con dos pestañas, la ventana sigue ahí y el panel no ha salido de ella.
    await expect(frames(page)).toHaveCount(1);

    await page.keyboard.down('Shift');
    const from = await headerPoint(page, 'detalle');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Shift');

    await expect(frames(page)).toHaveCount(0);
    await expect(tabTitles(page, 'lista')).toContainText(['Lista']);
    await expectPanelsAligned(page);
  });
});
