import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cell,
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

/** Marcos de las ventanas que flotan sobre el dock. @param {Page} page */
const frames = (page) => page.locator('.dock-window');

/**
 * Saca un grupo a una ventana del navegador con el botón «Popout» y espera a
 * que esté pintado en ella.
 *
 * @param {Page} page
 * @param {string} groupId
 * @returns {Promise<Page>} La ventana del navegador.
 */
async function popOut(page, groupId) {
  await focusGroup(page, groupId);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('popout').click()]);
  await expect(cell(popup, groupId)).toBeVisible();
  return popup;
}

/**
 * Las ventanas del layout que son popout.
 *
 * @param {Page} page
 * @returns {Promise<any[]>}
 */
async function popouts(page) {
  const { windows = [] } = await savedLayout(page);
  return windows.filter((/** @type {any} */ item) => item.popout);
}

/**
 * Lo que separa, en los eventos de puntero de una ventana, las coordenadas
 * de pantalla de las de su página.
 *
 * @param {Page} page
 * @returns {Promise<{ x: number, y: number }>}
 */
async function screenOffset(page) {
  await page.evaluate(() => {
    const note = (/** @type {PointerEvent} */ event) => {
      Object.assign(window, { screenOffset: { x: event.screenX - event.clientX, y: event.screenY - event.clientY } });
    };
    window.addEventListener('pointermove', note, { capture: true, once: true });
  });
  await page.mouse.move(6, 6);
  await page.mouse.move(9, 9);
  return page.evaluate('window.screenOffset');
}

/**
 * Punto de la ventana `from` que está, en la pantalla, donde el punto
 * `point` de la ventana `to`. Mientras se arrastra, el puntero sigue siendo
 * de la ventana en la que se pulsó: para llevarlo a otra hay que moverlo
 * fuera de la suya.
 *
 * @param {Page} from
 * @param {Page} to
 * @param {{ x: number, y: number }} point
 */
async function across(from, to, point) {
  const [here, there] = [await screenOffset(from), await screenOffset(to)];
  return { x: point.x + there.x - here.x, y: point.y + there.y - here.y };
}

/**
 * Lo que vale una propiedad CSS de un elemento.
 *
 * @param {import('@playwright/test').Locator} locator
 * @param {string} property
 */
const styleOf = (locator, property) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.describe('ventanas popout', () => {
  test.beforeEach(async ({ page }) => {
    await openPlayground(page);
  });

  test('«Popout» saca el grupo activo a una ventana del navegador, que lo pinta entero', async ({ page }) => {
    const popup = await popOut(page, 'mapa');

    await expect(tabTitles(popup, 'mapa')).toHaveText(['Mapa']);
    await expect(popup).toHaveTitle('Mapa');
    // En la página ya no está: ni en el layout ni flotando.
    await expect(cell(page, 'mapa')).toHaveCount(0);
    await expect(frames(page)).toHaveCount(0);
    await expect(page.getByTestId('status')).toHaveText('4 grupos · 1 ventana (1 fuera) · activo: mapa');

    // Ocupa la ventana entera, y el contenido tapa su hueco.
    const size = await popup.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }));
    expect(size).toMatchObject({ width: 640, height: 420 });
    expect(await boxOf(popup.locator('.dock-root'))).toEqual(size);
    expect(await boxOf(cell(popup, 'mapa'))).toEqual(size);
    await expectPanelsAligned(popup);
    const hole = await boxOf(popup.locator('.dock-group-body'));
    await expect(panel(popup, 'p-mapa').locator('.demo-size')).toHaveText(`${hole.width} × ${hole.height}`);
  });

  test('la ventana lleva los estilos de la página, y sigue sus cambios', async ({ page }) => {
    const popup = await popOut(page, 'detalle');

    // Los del dock y los de la propia página.
    for (const [selector, property] of [
      ['.dock-tabs', 'height'],
      ['.dock-tab-active', 'background-color'],
      ['.dock-tab-active', 'font-size'],
      ['.demo-content', 'padding-top'],
    ]) {
      const inPage = cell(page, 'lista').locator(selector).or(panel(page, 'p-lista').locator(selector));
      const expected = await styleOf(inPage, property);
      const actual = await styleOf(popup.locator(selector).first(), property);
      expect(actual, `${selector} { ${property} }`).toBe(expected);
    }
    expect(await styleOf(popup.locator('.dock-tabs'), 'height')).not.toBe('auto');

    // «Separar» cambia variables CSS en el contenedor del dock: la zona de
    // contenido encoge, y el contenido con ella.
    const before = await boxOf(body(popup, 'detalle'));
    await page.getByTestId('spaced').check();

    await expect.poll(() => styleOf(popup.locator('.dock-root'), '--dock-gap')).toBe('8px');
    await expect.poll(async () => (await boxOf(body(popup, 'detalle'))).width).toBe(before.width - 8);
    await expectPanelsAligned(popup);
  });

  test('cerrar la ventana del navegador devuelve sus paneles al dock, en una ventana que flota', async ({ page }) => {
    const popup = await popOut(page, 'detalle');
    await panel(popup, 'p-detalle').waitFor();

    await popup.close();

    await expect(frames(page)).toHaveCount(1);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    expect(await popouts(page)).toEqual([]);
    await expect(page.getByTestId('status')).toHaveText('4 grupos · 1 ventana · activo: detalle');
    // Queda centrada en el dock, con el tamaño que tenía.
    const dock = await boxOf(page.locator('.dock-root').first());
    const frame = await boxOf(frames(page));
    expect(frame.width).toBe(640);
    expect(frame.height).toBe(420);
    expect(Math.abs(frame.x - dock.x - (dock.width - 640) / 2)).toBeLessThanOrEqual(1);
    await expectPanelsAligned(page);
  });

  test('se guarda y se restaura con sus ventanas popout', async ({ page }) => {
    const popup = await popOut(page, 'mapa');
    await page.getByTestId('save').click();

    // Al volver al layout inicial, la ventana sobra y se cierra.
    await Promise.all([popup.waitForEvent('close'), page.getByTestId('reset').click()]);
    await expect(cell(page, 'mapa')).toBeVisible();
    expect(await popouts(page)).toEqual([]);

    const [again] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('restore').click()]);

    await expect(tabTitles(again, 'mapa')).toHaveText(['Mapa']);
    await expect(cell(page, 'mapa')).toHaveCount(0);
    expect(await popouts(page)).toHaveLength(1);
  });

  test('una pestaña que se suelta fuera de la ventana sale a una popout del tamaño de su grupo', async ({ page }) => {
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('La página no tiene tamaño');
    const from = pointIn(await boxOf(tab(page, 'p-eventos')));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 30, { steps: 4 });
    const group = await boxOf(cell(page, 'detalle'));
    await page.mouse.move(viewport.width + 200, 300, { steps: 6 });
    // Fuera de todas las ventanas no hay sitio que enseñar.
    await expect(page.locator('.dock-drop-overlay')).toBeHidden();
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.mouse.up()]);

    await expect(popup.locator('.dock-tab-title')).toHaveText(['Eventos']);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    const [item] = await popouts(page);
    expect(item.root.panels.map((/** @type {any} */ each) => each.id)).toEqual(['p-eventos']);
    expect(await popup.evaluate(() => [innerWidth, innerHeight])).toEqual([group.width, group.height]);
  });

  test('si el navegador no deja abrir la ventana, espera flotando al siguiente gesto', async ({ page }) => {
    // Como un bloqueador de ventanas emergentes: la primera vez no la abre.
    await page.evaluate(() => {
      const original = window.open;
      window.open = () => {
        window.open = original;
        return null;
      };
    });
    await focusGroup(page, 'mapa');

    await page.getByTestId('popout').click();

    await expect(frames(page)).toHaveCount(1);
    expect(await popouts(page)).toHaveLength(1);
    // Mientras espera, se distingue de una ventana que flota sin más.
    await expect(frames(page)).toHaveClass(/dock-window-blocked/);
    expect(await frames(page).evaluate((frame) => getComputedStyle(frame, '::before').outlineStyle)).toBe('dashed');

    const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Control')]);

    await expect(tabTitles(popup, 'mapa')).toHaveText(['Mapa']);
    await expect(frames(page)).toHaveCount(0);
  });

  test('`updateWindow` mueve la ventana del navegador y le cambia el tamaño', async ({ page }) => {
    const popup = await popOut(page, 'mapa');
    // Playwright fija el tamaño de la página de cada ventana: lo que cambia
    // con `resizeTo` es el de la ventana entera.
    const measures = () => popup.evaluate(() => [screenX, screenY, outerWidth, outerHeight]);
    const before = await measures();

    await page.evaluate(() => {
      const { dock } = /** @type {any} */ (window);
      dock.updateWindow(dock.windows[0].id, { x: 140, y: 110, width: 420, height: 310 });
    });

    await expect.poll(measures).toEqual([140, 110, 420, 310]);
    expect(before).not.toEqual([140, 110, 420, 310]);
    // Y el layout se queda con lo que se pidió: la ventana no lo corrige.
    await popup.waitForTimeout(1200);
    const [item] = await popouts(page);
    expect([item.x, item.y, item.width, item.height]).toEqual([140, 110, 420, 310]);
    await expectPanelsAligned(popup);
  });

  test('sin la cabecera de su grupo, el contenido ocupa la ventana entera', async ({ page }) => {
    const popup = await popOut(page, 'mapa');
    const header = cell(popup, 'mapa').locator('.dock-group-header');
    await expect(header).toBeVisible();

    // Lo que hace la opción `bare` del plugin con la que es un solo panel.
    await popup.locator('.dock-root').evaluate((root) => root.classList.add('dock-popout-bare'));

    await expect(header).toBeHidden();
    const size = await popup.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await expect.poll(() => boxOf(panel(popup, 'p-mapa'))).toEqual({ x: 0, y: 0, ...size });
  });

  test('Ctrl+Alt+Intro saca a una popout el panel de la pestaña con el foco, y otra vez lo deja flotando', async ({
    page,
  }) => {
    await tab(page, 'p-eventos').focus();

    const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Control+Alt+Enter')]);

    await expect(tabTitles(popup, 'detalle')).toHaveCount(0);
    await expect(tab(popup, 'p-eventos')).toBeVisible();
    await expect(tab(popup, 'p-eventos')).toBeFocused();
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    expect(await popouts(page)).toHaveLength(1);

    // La ventana se cierra con la tecla aún pulsada: no llega a soltarla.
    await popup.keyboard.press('Control+Alt+Enter').catch(() => {});

    await expect(frames(page)).toHaveCount(1);
    await expect(tab(page, 'p-eventos')).toBeFocused();
    expect(await popouts(page)).toEqual([]);
  });

  test('y si ni con un gesto la deja abrir, se queda flotando en el dock', async ({ page }) => {
    await page.evaluate(() => {
      window.open = () => null;
    });
    await focusGroup(page, 'mapa');
    await page.getByTestId('popout').click();
    expect(await popouts(page)).toHaveLength(1);

    await page.keyboard.press('Control');

    await expect.poll(() => popouts(page)).toEqual([]);
    await expect(frames(page)).toHaveCount(1);
    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa']);
    await expectPanelsAligned(page);
  });

  test.describe('arrastrar entre ventanas', () => {
    /**
     * Saca un grupo a una popout pequeña en la esquina de la pantalla. Mientras
     * se arrastra, manda la ventana en la que se pulsó: a otra solo se llega
     * por donde esa no la tapa, y ahí asoma lo justo.
     *
     * @param {Page} page
     * @param {string} groupId
     */
    async function popOutAtCorner(page, groupId) {
      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        page.evaluate((id) => {
          const { dock } = /** @type {any} */ (window).chinampa;
          dock.moveGroup(id, { position: 'window', popout: true, bounds: { x: 0, y: 0, width: 420, height: 300 } });
        }, groupId),
      ]);
      await expect(cell(popup, groupId)).toBeVisible();
      return popup;
    }

    /**
     * @param {Page} page
     * @param {{ x: number, y: number }} point
     */
    const isInside = async (page, point) => {
      const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
      return point.x >= 0 && point.y >= 0 && point.x < width && point.y < height;
    };

    test('una pestaña de la popout se arrastra hasta el dock, que enseña dónde cae', async ({ page }) => {
      const popup = await popOutAtCorner(page, 'detalle');
      const to = await across(popup, page, pointIn(await boxOf(body(page, 'mapa'))));
      test.skip(await isInside(popup, to), 'En este navegador, la popout tapa ese punto de la página');
      const from = pointIn(await boxOf(tab(popup, 'p-eventos')));

      await popup.mouse.move(from.x, from.y);
      await popup.mouse.down();
      await popup.mouse.move(from.x + 20, from.y + 20, { steps: 3 });
      await popup.mouse.move(to.x, to.y, { steps: 6 });

      // El sitio se enseña en la ventana en la que caería.
      await expect(dropOverlay(page)).toBeVisible();
      await expect(dropOverlay(popup)).toBeHidden();
      expect(await boxOf(dropOverlay(page))).toEqual(await boxOf(cell(page, 'mapa')));
      await popup.mouse.up();

      await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
      await expect(tabTitles(popup, 'detalle')).toHaveText(['Detalle']);
      await expect(panel(page, 'p-eventos')).toBeVisible();
      await expectPanelsAligned(page);
      await expectPanelsAligned(popup);
    });

    test('una pestaña del dock se arrastra hasta la popout', async ({ page }) => {
      const popup = await popOutAtCorner(page, 'mapa');
      // Lo alto de su tira de pestañas, que queda por encima de la página.
      const strip = await boxOf(cell(popup, 'mapa').locator('.dock-tabs'));
      const to = await across(page, popup, { x: strip.x + strip.width - 60, y: strip.y + 5 });
      test.skip(await isInside(page, to), 'En este navegador, la página tapa la popout entera');

      await dragTo(page, tab(page, 'p-eventos'), to, { drop: false });

      await expect(dropOverlay(popup)).toBeVisible();
      await expect(dropOverlay(page)).toBeHidden();
      await page.mouse.up();

      await expect(tabTitles(popup, 'mapa')).toHaveText(['Mapa', 'Eventos']);
      await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
      await expect(panel(popup, 'p-eventos')).toBeVisible();
      await expectPanelsAligned(popup);
      await expectPanelsAligned(page);
    });
  });

  test('F6 lleva el foco del dock a la popout, y de vuelta', async ({ page }) => {
    const popup = await popOut(page, 'mapa');
    /** Panel de la pestaña que tiene el foco. @param {Page} where */
    const focused = (where) => where.evaluate(() => document.activeElement?.getAttribute('data-panel-id') ?? null);

    await tab(page, 'p-detalle').focus();
    await page.keyboard.press('F6');
    await page.keyboard.press('F6');

    await expect.poll(() => focused(popup)).toBe('p-mapa');

    await popup.keyboard.press('F6');

    await expect.poll(() => focused(page)).toBe('p-lista');
  });

  test('con el foco en una pestaña de la popout, Alt+Intro devuelve el panel al dock', async ({ page }) => {
    const popup = await popOut(page, 'mapa');

    await tab(popup, 'p-mapa').focus();
    // La ventana se cierra al pulsar: soltar la tecla ya no tiene adónde ir.
    await Promise.all([popup.waitForEvent('close'), popup.keyboard.press('Alt+Enter').catch(() => {})]);

    await expect(tab(page, 'p-mapa')).toBeVisible();
    await expect(frames(page)).toHaveCount(0);
    expect((await savedLayout(page)).windows ?? []).toEqual([]);
  });
});

test.describe('ventanas popout con React', () => {
  /**
   * Botón de un panel `contador`, que cuenta sus pulsaciones en su estado.
   *
   * @param {Page} page
   * @param {string} id Id del panel.
   */
  const count = (page, id) => panel(page, id).getByTestId('count');

  test.beforeEach(async ({ page }) => {
    await page.goto('/react.html');
    await expect(cell(page, 'notas')).toHaveAttribute('style', /width/);
  });

  test('un panel conserva su estado al salir a una popout, y en ella sigue respondiendo', async ({ page }) => {
    await count(page, 'p-notas').click({ clickCount: 3 });
    await expect(panel(page, 'p-notas').getByTestId('note')).toHaveText('Tema claro · a la vista');

    // Su grupo ya tiene el foco: pulsar en su contenido sería contar otra vez.
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('popout').click()]);

    await expect(count(popup, 'p-notas')).toHaveText('Pulsado 3 veces');
    // `ownerDocument` le dice al componente dónde está pintado.
    await expect(panel(popup, 'p-notas').getByTestId('note')).toHaveText('Tema claro · a la vista · en otra ventana');
    await count(popup, 'p-notas').click();
    await expect(count(popup, 'p-notas')).toHaveText('Pulsado 4 veces');

    // Sigue en el árbol de React de la página: le llega su contexto.
    await page.getByTestId('theme').click();
    await expect(panel(popup, 'p-notas').getByTestId('note')).toContainText('Tema oscuro');
    // Y los estilos de la página, con los que se pinta ese tema.
    const content = panel(popup, 'p-notas').locator('.demo-content');
    expect(await styleOf(content, 'background-color')).toBe('rgb(22, 27, 34)');

    await popup.close();

    await expect(count(page, 'p-notas')).toHaveText('Pulsado 4 veces');
    await expect(panel(page, 'p-notas').getByTestId('note')).toHaveText('Tema oscuro · a la vista');
    await count(page, 'p-notas').click();
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 5 veces');
  });

  test('la cabecera de React de una cámara se pinta también en la popout', async ({ page }) => {
    const popup = await popOut(page, 'cam-1');

    const header = cell(popup, 'cam-1').locator('.demo-camera-header');
    await expect(header).toHaveText('Cámara 1□×');
    // Y sus botones siguen llamando al dock de la página.
    await Promise.all([popup.waitForEvent('close'), header.getByTitle('Cerrar').click()]);
    await expect(page.getByTestId('status')).toContainText('5 paneles');
  });
});
