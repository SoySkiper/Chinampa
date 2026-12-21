import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  cellBox,
  cells,
  dragTo,
  dropOverlay,
  expectPanelsAligned,
  focusGroup,
  openPlayground,
  panel,
  pointIn,
  savedLayout,
  tab,
} from './helpers.js';

/** @typedef {import('@playwright/test').Page} Page */

test.beforeEach(async ({ page }) => {
  await openPlayground(page);
});

/** @param {Page} page */
const dockBox = (page) => boxOf(page.locator('.dock-root'));

/** Contenido de los paneles que está a la vista. @param {Page} page */
const shownPanels = (page) => page.locator('.dock-panel:not(.dock-panel-hidden)');

/** @param {Page} page */
const status = (page) => page.getByTestId('status');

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
 * Doble clic en el hueco libre de la cabecera de un grupo.
 *
 * @param {Page} page
 * @param {string} groupId
 */
async function doubleClickHeader(page, groupId) {
  const point = await headerPoint(page, groupId);
  await page.mouse.dblclick(point.x, point.y);
}

/**
 * Espera a que un grupo ocupe todo el dock, con el contenido de su panel en
 * su zona de contenido y sin ningún otro a la vista.
 *
 * @param {Page} page
 * @param {string} groupId
 * @param {string} panelId Su panel a la vista.
 */
async function expectMaximized(page, groupId, panelId) {
  await expect(async () => {
    expect(await cellBox(page, groupId)).toEqual(await dockBox(page));
    expect(await boxOf(panel(page, panelId))).toEqual(await boxOf(body(page, groupId)));
  }).toPass({ timeout: 2000 });
  await expect(shownPanels(page)).toHaveCount(1);
  await expect(page.locator('.dock-root')).toHaveClass(/dock-maximized/);
}

/**
 * Elementos que hay bajo una rejilla de puntos del dock y que no son ni del
 * grupo ni del contenido de sus paneles.
 *
 * @param {Page} page
 * @param {string} groupId
 */
const strangersOver = (page, groupId) =>
  page.evaluate((id) => {
    const root = document.querySelector('.dock-root');
    const cell = document.querySelector(`.dock-grid-cell[data-group-id="${id}"]`);
    if (!root || !cell) return ['sin grupo'];

    const own = new Set([...cell.querySelectorAll('.dock-tab')].map((element) => element.getAttribute('data-panel-id')));
    const { x, y, width, height } = root.getBoundingClientRect();
    /** @type {string[]} */
    const strangers = [];
    for (let i = 1; i < 12; i += 1) {
      for (let j = 1; j < 12; j += 1) {
        const element = document.elementFromPoint(x + (width * i) / 12, y + (height * j) / 12);
        const content = element?.closest('.dock-panel');
        const mine = element && (cell.contains(element) || (content && own.has(content.getAttribute('data-panel-id'))));
        if (!mine) strangers.push(element ? `${element.tagName}.${element.className}` : 'nada');
      }
    }
    return strangers;
  }, groupId);

test.describe('maximizar un grupo', () => {
  test('un doble clic en su cabecera le da todo el dock, y otro lo devuelve a su sitio', async ({ page }) => {
    const before = { mapa: await cellBox(page, 'mapa'), lista: await cellBox(page, 'lista') };

    await doubleClickHeader(page, 'mapa');

    await expectMaximized(page, 'mapa', 'p-mapa');
    await expect(status(page)).toHaveText('4 grupos · activo: mapa (maximizado)');
    await expect(cell(page, 'lista')).toBeHidden();
    await expect(page.locator('.dock-sash')).toHaveCount(0);

    await doubleClickHeader(page, 'mapa');

    await expect(status(page)).toHaveText('4 grupos · activo: mapa');
    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    expect(await cellBox(page, 'mapa')).toEqual(before.mapa);
    expect(await cellBox(page, 'lista')).toEqual(before.lista);
    await expectPanelsAligned(page);
  });

  test('el botón de su cabecera hace lo mismo, y dice lo que va a hacer', async ({ page }) => {
    const before = await cellBox(page, 'mapa');
    const button = cell(page, 'mapa').locator('.dock-maximize-button');
    await expect(button).toHaveAccessibleName('Maximizar');

    await button.click();

    await expectMaximized(page, 'mapa', 'p-mapa');
    await expect(button).toHaveAccessibleName('Restaurar');
    await expect(button).toHaveAttribute('aria-pressed', 'true');

    await button.click();

    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    expect(await cellBox(page, 'mapa')).toEqual(before);
    await expectPanelsAligned(page);
  });

  test('sobre una pestaña, también', async ({ page }) => {
    await tab(page, 'p-eventos').dblclick();

    await expectMaximized(page, 'detalle', 'p-eventos');
  });

  test('lo que queda tapado no asoma ni recibe el puntero', async ({ page }) => {
    await doubleClickHeader(page, 'mapa');
    await expectMaximized(page, 'mapa', 'p-mapa');

    // Debajo siguen los demás grupos, el contenido de sus paneles y un iframe.
    expect(await strangersOver(page, 'mapa')).toEqual([]);

    // Donde estaba la lista ahora se pulsa el mapa: el foco no cambia.
    const dock = await dockBox(page);
    await page.mouse.click(dock.x + 60, dock.y + dock.height / 2);
    await expect(status(page)).toHaveText('4 grupos · activo: mapa (maximizado)');
  });

  test('una cámara se maximiza desde su cabecera propia sin recargar su iframe', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await page.evaluate('document.querySelector(\'.dock-panel[data-panel-id="p-camara"]\').marca = "mismo nodo"');
    const before = await cellBox(page, 'camaras');

    await cell(page, 'camaras').locator('.demo-camera-title').dblclick();
    await expectMaximized(page, 'camaras', 'p-camara');
    expect(await frame.evaluate('window.marca')).toBe('intacto');

    await cell(page, 'camaras').locator('.demo-camera-title').dblclick();
    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    expect(await cellBox(page, 'camaras')).toEqual(before);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    expect(await page.evaluate('document.querySelector(\'.dock-panel[data-panel-id="p-camara"]\').marca')).toBe(
      'mismo nodo',
    );
  });

  test('dos clics seguidos en el botón de cerrar una pestaña no maximizan el grupo', async ({ page }) => {
    // El primero cierra «Eventos»; el segundo cae en el hueco que deja en la cabecera.
    await tab(page, 'p-eventos').locator('.dock-tab-close').dblclick();

    await expect(tab(page, 'p-eventos')).toHaveCount(0);
    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    await expect(shownPanels(page)).toHaveCount(4);
  });

  test('sigue el tamaño del dock', async ({ page }) => {
    await doubleClickHeader(page, 'mapa');
    await expectMaximized(page, 'mapa', 'p-mapa');

    await page.setViewportSize({ width: 700, height: 450 });

    await expectMaximized(page, 'mapa', 'p-mapa');
  });
});

test.describe('el botón «Maximizar»', () => {
  test('maximiza el grupo activo y lo devuelve a su sitio', async ({ page }) => {
    const before = await cellBox(page, 'detalle');
    await focusGroup(page, 'detalle');

    await page.getByTestId('maximize').click();

    await expectMaximized(page, 'detalle', 'p-detalle');
    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('maximize').click();

    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'false');
    expect(await cellBox(page, 'detalle')).toEqual(before);
    await expectPanelsAligned(page);
  });

  test('al abrir otro grupo, el layout vuelve a verse entero', async ({ page }) => {
    await focusGroup(page, 'mapa');
    await page.getByTestId('maximize').click();
    await expectMaximized(page, 'mapa', 'p-mapa');

    await page.getByTestId('add-right').click();

    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'false');
    await expect(cells(page)).toHaveCount(5);
    await expect(shownPanels(page)).toHaveCount(5);
    await expectPanelsAligned(page);
  });

  test('se guarda y se restaura con el layout', async ({ page }) => {
    await focusGroup(page, 'mapa');
    await page.getByTestId('maximize').click();
    expect((await savedLayout(page)).maximizedGroupId).toBe('mapa');

    await page.getByTestId('save').click();
    await page.getByTestId('reset').click();
    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    await expectPanelsAligned(page);

    await page.getByTestId('restore').click();
    await expectMaximized(page, 'mapa', 'p-mapa');
  });
});

test.describe('maximizar y arrastrar', () => {
  test('soltar una pestaña del grupo maximizado a un lado lo parte, y el layout vuelve a verse entero', async ({
    page,
  }) => {
    await tab(page, 'p-eventos').dblclick();
    await expectMaximized(page, 'detalle', 'p-eventos');

    const dock = await dockBox(page);
    await dragTo(page, tab(page, 'p-eventos'), pointIn(dock, 0.95, 0.6), { drop: false });
    await expect(dropOverlay(page)).toBeVisible();
    await page.mouse.up();

    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    await expect(cells(page)).toHaveCount(5);
    await expect(shownPanels(page)).toHaveCount(5);
    await expectPanelsAligned(page);
  });

  test('cambiar el orden de sus pestañas no lo restaura', async ({ page }) => {
    await tab(page, 'p-eventos').dblclick();
    await expectMaximized(page, 'detalle', 'p-eventos');

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(tab(page, 'p-detalle')), 0.2));

    await expect(cell(page, 'detalle').locator('.dock-tab-title')).toHaveText(['Eventos', 'Detalle']);
    await expectMaximized(page, 'detalle', 'p-eventos');
  });
});

test.describe('maximizar una ventana flotante', () => {
  /** @param {Page} page */
  const frames = (page) => page.locator('.dock-window');

  /**
   * Saca un grupo a una ventana con el botón «Flotar».
   *
   * @param {Page} page
   * @param {string} groupId
   */
  async function float(page, groupId) {
    await focusGroup(page, groupId);
    await page.getByTestId('float').click();
    await expect(frames(page).filter({ has: cell(page, groupId) })).toBeVisible();
  }

  test('un doble clic en su cabecera le da todo el dock, y otro la devuelve a su sitio y a su tamaño', async ({
    page,
  }) => {
    await float(page, 'mapa');
    const before = await boxOf(frames(page));

    await doubleClickHeader(page, 'mapa');

    await expectMaximized(page, 'mapa', 'p-mapa');
    expect(await boxOf(frames(page))).toEqual(await dockBox(page));
    await expect(frames(page).locator('.dock-window-resize').first()).toBeHidden();
    expect(await strangersOver(page, 'mapa')).toEqual([]);

    await doubleClickHeader(page, 'mapa');

    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-maximized/);
    expect(await boxOf(frames(page))).toEqual(before);
    await expect(frames(page).locator('.dock-window-resize').first()).toBeVisible();
    await expectPanelsAligned(page);
  });

  test('mientras ocupa todo el dock no se mueve al arrastrar su cabecera', async ({ page }) => {
    await float(page, 'mapa');
    await doubleClickHeader(page, 'mapa');
    await expectMaximized(page, 'mapa', 'p-mapa');

    const from = await headerPoint(page, 'mapa');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 120, from.y + 80, { steps: 6 });
    await page.mouse.up();

    await expectMaximized(page, 'mapa', 'p-mapa');
    expect(await boxOf(frames(page))).toEqual(await dockBox(page));
  });

  test('un grupo del layout principal tapa también las ventanas', async ({ page }) => {
    await float(page, 'mapa');

    await doubleClickHeader(page, 'detalle');

    await expectMaximized(page, 'detalle', 'p-detalle');
    await expect(frames(page)).toBeHidden();
    expect(await strangersOver(page, 'detalle')).toEqual([]);

    await doubleClickHeader(page, 'detalle');

    await expect(frames(page)).toBeVisible();
    await expectPanelsAligned(page);
  });
});
