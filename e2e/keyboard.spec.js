import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  cellBox,
  cells,
  expectPanelsAligned,
  openPlayground,
  panel,
  savedLayout,
  tab,
  tabTitles,
} from './helpers.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

/** Sash entre la lista y la columna central. @param {Page} page */
const firstColumnSash = (page) => page.locator('.dock-sash-horizontal').first();

/** Marcos de las ventanas flotantes. @param {Page} page */
const frames = (page) => page.locator('.dock-window');

/** @param {Page} page */
const status = (page) => page.getByTestId('status');

/** Hueco del grupo en el que está la pestaña de un panel. @param {Page} page @param {string} panelId */
const cellOf = (page, panelId) => page.locator('.dock-grid-cell').filter({ has: tab(page, panelId) });

/**
 * Estilo del contorno de un elemento: `none` si el foco no se ve en él.
 *
 * @param {Locator} locator
 */
const outlineOf = (locator) => locator.evaluate((element) => getComputedStyle(element).outlineStyle);

test.describe('pestañas con el teclado', () => {
  test.beforeEach(async ({ page }) => {
    await openPlayground(page);
  });

  test('las flechas, Inicio y Fin recorren la tira sin cambiar de panel, e Intro lo elige', async ({ page }) => {
    await tab(page, 'p-detalle').focus();

    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'p-eventos')).toBeFocused();
    expect(await outlineOf(tab(page, 'p-eventos'))).toBe('solid');
    await expect(panel(page, 'p-detalle')).toBeVisible();

    // Al llegar al final, da la vuelta.
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'p-detalle')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'p-eventos')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tab(page, 'p-detalle')).toBeFocused();
    await page.keyboard.press('End');
    await expect(tab(page, 'p-eventos')).toBeFocused();
    await expect(panel(page, 'p-detalle')).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expect(panel(page, 'p-detalle')).toBeHidden();
    await expect(tab(page, 'p-eventos')).toBeFocused();
  });

  test('cada tira es una sola parada del tabulador: la de su panel a la vista', async ({ page }) => {
    await expect(tab(page, 'p-detalle')).toHaveAttribute('tabindex', '0');
    await expect(tab(page, 'p-eventos')).toHaveAttribute('tabindex', '-1');
    await expect(page.locator('.dock-tab[tabindex="0"]')).toHaveCount(3);
    await expect(page.locator('.dock-tab-close:not([tabindex="-1"])')).toHaveCount(0);

    await tab(page, 'p-eventos').focus();
    await page.keyboard.press('Space');

    await expect(tab(page, 'p-eventos')).toHaveAttribute('tabindex', '0');
    await expect(tab(page, 'p-detalle')).toHaveAttribute('tabindex', '-1');
  });

  test('Supr cierra la pestaña, y el foco pasa a la que ocupa su sitio', async ({ page }) => {
    await tab(page, 'p-detalle').focus();

    await page.keyboard.press('Delete');
    await expect(tab(page, 'p-detalle')).toHaveCount(0);
    await expect(tab(page, 'p-eventos')).toBeFocused();

    // Con la última se va el grupo, y el foco pasa al que queda activo: a su
    // pestaña o, como aquí, que no las tiene, a su contenido.
    await page.keyboard.press('Delete');
    await expect(cells(page)).toHaveCount(3);
    await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'camaras');
    await expect(panel(page, 'p-camara')).toBeFocused();
    await expectPanelsAligned(page);
  });

  test('la pestaña a la vista dice qué contenido controla, y el contenido, de quién es', async ({ page }) => {
    /** Elementos que señalan un contenido que no está en la página. */
    const dangling = () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('[aria-controls]')].filter(
            (element) => !document.getElementById(element.getAttribute('aria-controls') ?? ''),
          ).length,
      );
    const id = await tab(page, 'p-detalle').getAttribute('aria-controls');

    expect(id).toBeTruthy();
    await expect(panel(page, 'p-detalle')).toHaveAttribute('id', /** @type {string} */ (id));
    await expect(page.getByRole('tabpanel', { name: 'Detalle' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Eventos' })).toHaveAttribute('aria-selected', 'false');
    // El contenido de `Eventos` no existe hasta que se ve: su pestaña no lo señala.
    await expect(tab(page, 'p-eventos')).not.toHaveAttribute('aria-controls');
    expect(await dangling()).toBe(0);

    await tab(page, 'p-eventos').click();

    await expect(page.getByRole('tabpanel', { name: 'Eventos' })).toBeVisible();
    await expect(tab(page, 'p-detalle')).not.toHaveAttribute('aria-controls');
    expect(await dangling()).toBe(0);
  });
});

test.describe('sashes con el teclado', () => {
  test.beforeEach(async ({ page }) => {
    await openPlayground(page);
  });

  test('las flechas mueven un sash, e Inicio y Fin lo llevan a sus topes', async ({ page }) => {
    const sash = firstColumnSash(page);
    const lista = await cellBox(page, 'lista');
    const mapa = await cellBox(page, 'mapa');

    await sash.focus();
    await page.keyboard.press('ArrowRight');
    expect((await cellBox(page, 'lista')).width).toBe(lista.width + 16);
    expect((await cellBox(page, 'mapa')).width).toBe(mapa.width - 16);
    // El foco se ve en la línea del sash, como al pasar el ratón.
    expect(await sash.evaluate((element) => getComputedStyle(element, '::after').width)).toBe('3px');

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect((await cellBox(page, 'lista')).width).toBe(lista.width - 16);
    expect((await savedLayout(page)).root.sizes[0]).toBe(lista.width - 16);

    await page.keyboard.press('Home');
    expect((await cellBox(page, 'lista')).width).toBe(100);
    await expect(sash).toHaveAttribute('aria-valuenow', '0');

    await page.keyboard.press('End');
    expect((await cellBox(page, 'mapa')).width).toBe(100);
    expect((await cellBox(page, 'camaras')).width).toBe(100);
    await expect(sash).toHaveAttribute('aria-valuenow', '100');
    await expect(sash).toBeFocused();
    await expectPanelsAligned(page);
  });

  test('el de una rama anidada se mueve con las flechas de su eje', async ({ page }) => {
    const sash = page.locator('.dock-sash-vertical');
    const mapa = await cellBox(page, 'mapa');

    await sash.focus();
    await page.keyboard.press('ArrowDown');
    expect((await cellBox(page, 'mapa')).height).toBe(mapa.height + 16);

    // Las del otro eje no son suyas.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    expect(await cellBox(page, 'mapa')).toEqual(mapa);
  });

  test('entre todos son una sola parada del tabulador, y AvPág y RePág pasan de uno a otro', async ({ page }) => {
    const stops = page.locator('.dock-sash[tabindex="0"]');
    await expect(stops).toHaveCount(1);
    await expect(page.locator('.dock-sash[tabindex="-1"]')).toHaveCount(2);
    const first = firstColumnSash(page);
    // Va después en el orden en que se leen: está más abajo.
    const second = page.locator('.dock-sash-vertical');

    await first.focus();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageDown');
    await expect(second).toBeFocused();
    await expect(stops).toHaveCount(1);
    await expect(second).toHaveAttribute('tabindex', '0');

    // El que tiene el foco se sigue moviendo con sus flechas.
    const mapa = await cellBox(page, 'mapa');
    await page.keyboard.press('ArrowDown');
    expect((await cellBox(page, 'mapa')).height).toBe(mapa.height + 16);

    await page.keyboard.press('PageUp');
    await expect(second).not.toBeFocused();
    await expect(page.locator('.dock-sash:focus')).toHaveAttribute('tabindex', '0');
  });

  test('cada sash tiene nombre, y bloqueado sale del orden del tabulador', async ({ page }) => {
    const sashes = page.getByRole('separator', { name: 'Cambiar tamaño' });
    await expect(sashes).toHaveCount(3);
    await expect(firstColumnSash(page)).toHaveAttribute('tabindex', '0');
    const lista = await cellBox(page, 'lista');

    await page.getByTestId('lock').check();
    await expect(firstColumnSash(page)).not.toHaveAttribute('tabindex');
    await firstColumnSash(page).dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true });
    expect(await cellBox(page, 'lista')).toEqual(lista);
  });
});

test.describe('plugin de teclado', () => {
  test.beforeEach(async ({ page }) => {
    await openPlayground(page);
  });

  test('F6 lleva el foco de grupo en grupo, y Mayús+F6 vuelve', async ({ page }) => {
    const active = page.locator('.dock-grid-cell-active');
    await tab(page, 'p-lista').focus();

    await page.keyboard.press('F6');
    await expect(tab(page, 'p-mapa')).toBeFocused();
    await expect(active).toHaveAttribute('data-group-id', 'mapa');
    await page.keyboard.press('F6');
    await expect(tab(page, 'p-detalle')).toBeFocused();

    // Un grupo sin pestañas recibe el foco en su contenido.
    await page.keyboard.press('F6');
    await expect(panel(page, 'p-camara')).toBeFocused();
    await expect(active).toHaveAttribute('data-group-id', 'camaras');
    await page.keyboard.press('F6');
    await expect(tab(page, 'p-lista')).toBeFocused();

    await page.keyboard.press('Shift+F6');
    await expect(panel(page, 'p-camara')).toBeFocused();
    await page.keyboard.press('Shift+F6');
    await expect(tab(page, 'p-detalle')).toBeFocused();
  });

  test('Tab recorre cada grupo, su cabecera y su contenido, en el orden en que se leen', async ({ page }) => {
    const maximizeOf = (/** @type {string} */ id) => cell(page, id).locator('.dock-maximize-button');
    await tab(page, 'p-lista').focus();

    await page.keyboard.press('Tab');
    await expect(maximizeOf('lista')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel(page, 'p-lista')).toBeFocused();
    expect(await outlineOf(panel(page, 'p-lista'))).toBe('solid');

    // Del contenido de un grupo a la cabecera del siguiente, aunque en el
    // DOM lo que sigue sea el contenido de otro panel.
    await page.keyboard.press('Tab');
    await expect(tab(page, 'p-mapa')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(panel(page, 'p-mapa')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(tab(page, 'p-detalle')).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    await expect(panel(page, 'p-mapa')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(maximizeOf('mapa')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(tab(page, 'p-mapa')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(panel(page, 'p-lista')).toBeFocused();
  });

  test('el tabulador entra en el dock por su primer grupo y sale por donde entró', async ({ page }) => {
    // Lo último que hay antes del dock.
    const before = page.getByRole('link', { name: 'React' });
    await before.focus();

    await page.keyboard.press('Tab');
    await expect(tab(page, 'p-lista')).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    await expect(before).toBeFocused();
  });

  test('lo último del recorrido son los sashes, y desde ellos Tab sale del dock', async ({ page }) => {
    await panel(page, 'p-camara').focus();
    // El contenido de la cámara es un iframe: desde su envoltorio, el
    // tabulador entra en él, y eso es del navegador.
    await page.keyboard.press('Shift+Tab');
    await expect(cell(page, 'camaras').locator('.dock-maximize-button')).toBeFocused();

    await page.locator('.dock-sash[tabindex="0"]').focus();
    await page.keyboard.press('Shift+Tab');
    // Hacia atrás entra en el contenido por su última parada: el iframe.
    await expect(panel(page, 'p-camara').locator('iframe')).toBeFocused();

    await page.locator('.dock-sash[tabindex="0"]').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.dock-root :focus')).toHaveCount(0);
  });

  test('las teclas que reenvía el iframe de una cámara valen como en su panel', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.locator('body').click();
    await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'camaras');

    // F6 no sale de un iframe: llega al dock por el bus.
    await page.keyboard.press('F6');
    await expect(tab(page, 'p-lista')).toBeFocused();

    await frame.locator('body').click();
    await page.keyboard.press('Shift+Tab');
    await expect(cell(page, 'camaras').locator('.dock-maximize-button')).toBeFocused();
  });

  test('dice a un lector de pantalla dónde queda lo que se mueve', async ({ page }) => {
    const live = page.locator('.dock-root > .dock-live');
    await expect(live).toHaveAttribute('role', 'status');
    await expect(live).toBeEmpty();
    await tab(page, 'p-detalle').focus();

    await page.keyboard.press('Shift+ArrowRight');
    await expect(live).toHaveText('Detalle: pestaña 2 de 2, grupo 3 de 4');

    await page.keyboard.press('Shift+Enter');
    await expect(live).toHaveText('Detalle: maximizado');
    await page.keyboard.press('Escape');
    await expect(live).toHaveText('Detalle: restaurado');
  });

  test('Ctrl+Alt+flecha mueve el grupo entero, con todos sus paneles', async ({ page }) => {
    await tab(page, 'p-eventos').focus();

    // Sin vecino debajo: va al borde de abajo del layout entero.
    await page.keyboard.press('Control+Alt+ArrowDown');

    const detalle = await cellBox(page, 'detalle');
    const lista = await cellBox(page, 'lista');
    expect(detalle.x).toBe(lista.x);
    expect(detalle.y).toBeGreaterThan(lista.y + lista.height - 1);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expect(tab(page, 'p-eventos')).toBeFocused();
    await expectPanelsAligned(page);
  });

  test('una ventana que flota tiene nombre, y Alt+Supr la cierra', async ({ page }) => {
    await tab(page, 'p-eventos').focus();
    await page.keyboard.press('Alt+Enter');
    await expect(page.getByRole('group', { name: 'Ventana' })).toHaveCount(1);
    await expect(tab(page, 'p-eventos')).toBeFocused();

    await page.keyboard.press('Alt+Delete');

    await expect(frames(page)).toHaveCount(0);
    await expect(tab(page, 'p-eventos')).toHaveCount(0);
    await expect(page.locator('.dock-root > .dock-live')).toHaveText('Ventana cerrada');
    await expect(page.locator('.dock-tab:focus')).toHaveCount(1);
  });

  test('Mayús+flecha mueve la pestaña dentro de su tira', async ({ page }) => {
    await tab(page, 'p-detalle').focus();

    await page.keyboard.press('Shift+ArrowRight');
    await expect(tabTitles(page, 'detalle')).toHaveText(['Eventos', 'Detalle']);
    await expect(tab(page, 'p-detalle')).toBeFocused();

    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expect(tab(page, 'p-detalle')).toBeFocused();
  });

  test('al llegar al final de la tira, o hacia arriba y hacia abajo, pasa al grupo vecino', async ({ page }) => {
    await tab(page, 'p-detalle').focus();

    // A la izquierda ya es la primera: va a la lista, al final de su tira.
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tabTitles(page, 'lista')).toHaveText(['Lista', 'Detalle']);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Eventos']);
    await expect(tab(page, 'p-detalle')).toBeFocused();
    await expect(panel(page, 'p-detalle')).toBeVisible();

    // De vuelta a la derecha, entra por el principio de la tira del vecino con
    // el que más linda.
    await page.keyboard.press('Shift+ArrowRight');
    await expect(tabTitles(page, 'mapa')).toHaveText(['Detalle', 'Mapa']);
    await expect(tab(page, 'p-detalle')).toBeFocused();

    await page.keyboard.press('Shift+ArrowDown');
    await expect(tabTitles(page, 'detalle')).toHaveText(['Eventos', 'Detalle']);
    await expect(tab(page, 'p-detalle')).toBeFocused();
    await expect(cells(page)).toHaveCount(4);
    await expectPanelsAligned(page);
  });

  test('sin vecino a ese lado, el panel abre un hueco nuevo', async ({ page }) => {
    const detalle = await cellBox(page, 'detalle');
    await tab(page, 'p-eventos').focus();

    await page.keyboard.press('Shift+ArrowDown');

    await expect(cells(page)).toHaveCount(5);
    const eventos = await boxOf(cellOf(page, 'p-eventos'));
    expect(eventos.x).toBe(detalle.x);
    expect(eventos.y + eventos.height).toBe(detalle.y + detalle.height);
    expect(eventos.y).toBeGreaterThan(detalle.y);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    await expect(tab(page, 'p-eventos')).toBeFocused();
    await expectPanelsAligned(page);
  });

  test('Ctrl+Mayús+flecha lo saca a un hueco nuevo a ese lado de su grupo', async ({ page }) => {
    const detalle = await cellBox(page, 'detalle');
    await tab(page, 'p-eventos').focus();

    await page.keyboard.press('Control+Shift+ArrowRight');

    await expect(cells(page)).toHaveCount(5);
    const eventos = await boxOf(cellOf(page, 'p-eventos'));
    expect(eventos.y).toBe(detalle.y);
    expect(eventos.x + eventos.width).toBe(detalle.x + detalle.width);
    expect(eventos.x).toBeGreaterThan(detalle.x);
    await expect(tab(page, 'p-eventos')).toBeFocused();

    // Con un solo panel no hay nada que sacar.
    await page.keyboard.press('Control+Shift+ArrowUp');
    await expect(cells(page)).toHaveCount(5);
  });

  test('con un grupo que intercambia en lugar de apilar, cambia de sitio con su panel sin recargarlo', async ({
    page,
  }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await tab(page, 'p-mapa').focus();

    await page.keyboard.press('Shift+ArrowRight');

    await expect(cell(page, 'camaras').locator('.demo-camera-title')).toHaveText('Mapa');
    await expect(tabTitles(page, 'mapa')).toHaveText(['Cámara']);
    // Su grupo de ahora no tiene pestañas: el foco va con él, a su contenido.
    await expect(panel(page, 'p-mapa')).toBeFocused();
    expect(await boxOf(panel(page, 'p-mapa'))).toEqual(await boxOf(body(page, 'camaras')));
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });

  test('en el mosaico, sin cabeceras, las cámaras cambian de sitio entre ellas', async ({ page }) => {
    await page.getByTestId('mosaic').click();
    await expect(cells(page)).toHaveCount(4);
    const frame = await cameraFrame(page, 'p-cam-1');
    await frame.evaluate('window.marca = "intacto"');

    // Sin pestañas, a un grupo se llega con F6 desde cualquier parte del dock.
    await page.locator('.dock-sash').first().focus();
    await page.keyboard.press('F6');
    await page.keyboard.press('Shift+F6');
    await expect(panel(page, 'p-cam-1')).toBeFocused();

    await page.keyboard.press('Shift+ArrowRight');
    expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(await boxOf(body(page, 'cam-2')));
    expect(await boxOf(panel(page, 'p-cam-2'))).toEqual(await boxOf(body(page, 'cam-1')));
    await expect(panel(page, 'p-cam-1')).toBeFocused();

    await page.keyboard.press('Shift+ArrowDown');
    expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(await boxOf(body(page, 'cam-4')));
    await expect(cells(page)).toHaveCount(4);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });

  test('Mayús+Intro maximiza el grupo de la pestaña, y Escape lo devuelve a su sitio', async ({ page }) => {
    const dock = await boxOf(page.locator('.dock-root'));
    const detalle = await cellBox(page, 'detalle');
    await tab(page, 'p-detalle').focus();
    await page.keyboard.press('ArrowRight');

    // Se maximiza con el panel de la pestaña que tiene el foco a la vista.
    await page.keyboard.press('Shift+Enter');
    await expect(async () => expect(await cellBox(page, 'detalle')).toEqual(dock)).toPass({ timeout: 2000 });
    await expect(status(page)).toHaveText('4 grupos · activo: detalle (maximizado)');
    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expect(tab(page, 'p-eventos')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(async () => expect(await cellBox(page, 'detalle')).toEqual(detalle)).toPass({ timeout: 2000 });
    await expect(status(page)).toHaveText('4 grupos · activo: detalle');
    await expect(tab(page, 'p-eventos')).toBeFocused();

    // El mismo atajo lo devuelve.
    await page.keyboard.press('Shift+Enter');
    await expect(status(page)).toContainText('(maximizado)');
    await page.keyboard.press('Shift+Enter');
    await expect(status(page)).not.toContainText('(maximizado)');
    await expectPanelsAligned(page);
  });

  test('Alt+Intro saca el panel a una ventana, las flechas con Alt la mueven y le cambian el tamaño', async ({
    page,
  }) => {
    await tab(page, 'p-eventos').focus();

    await page.keyboard.press('Alt+Enter');
    await expect(frames(page)).toHaveCount(1);
    await expect(frames(page).locator('.dock-tab-title')).toHaveText(['Eventos']);
    await expect(tab(page, 'p-eventos')).toBeFocused();
    const box = await boxOf(frames(page));

    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowUp');
    expect(await boxOf(frames(page))).toEqual({ ...box, x: box.x + 16, y: box.y - 16 });

    await page.keyboard.press('Alt+Shift+ArrowDown');
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    expect(await boxOf(frames(page))).toEqual({
      x: box.x + 16,
      y: box.y - 16,
      width: box.width - 16,
      height: box.height + 16,
    });
    await expect(tab(page, 'p-eventos')).toBeFocused();
    await expectPanelsAligned(page);

    // El mismo atajo lo devuelve al layout, a su borde derecho.
    const dock = await boxOf(page.locator('.dock-root'));
    await page.keyboard.press('Alt+Enter');
    await expect(frames(page)).toHaveCount(0);
    await expect(cells(page)).toHaveCount(5);
    const eventos = await boxOf(cellOf(page, 'p-eventos'));
    expect(eventos.x + eventos.width).toBe(dock.x + dock.width);
    expect(eventos.height).toBe(dock.height);
    await expect(tab(page, 'p-eventos')).toBeFocused();
  });

  test('con «Arrastrar» apagado, tampoco mueve nada el teclado', async ({ page }) => {
    await page.getByTestId('dnd').uncheck();
    await tab(page, 'p-detalle').focus();
    const before = await savedLayout(page);

    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Control+Shift+ArrowUp');
    await page.keyboard.press('Alt+Enter');
    expect(await savedLayout(page)).toEqual(before);

    // Lo demás sigue: llevar el foco a otro grupo no arrastra nada.
    await page.keyboard.press('F6');
    await expect(panel(page, 'p-camara')).toBeFocused();
  });
});

test.describe('plugin de teclado en React', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/react.html');
    await expect(cell(page, 'notas')).toHaveAttribute('style', /width/);
  });

  test('mueve un panel a otro grupo sin que su componente pierda el estado', async ({ page }) => {
    const count = panel(page, 'p-notas').getByTestId('count');
    await count.click();
    await expect(count).toHaveText('Pulsado 1 veces');
    await tab(page, 'p-notas').focus();

    await page.keyboard.press('Shift+ArrowRight');
    await expect(tabTitles(page, 'notas')).toHaveText(['Tareas', 'Notas']);
    await page.keyboard.press('Shift+ArrowRight');

    await expect(tabTitles(page, 'mapa')).toHaveText(['Notas', 'Mapa']);
    await expect(tab(page, 'p-notas')).toBeFocused();
    await expect(count).toHaveText('Pulsado 1 veces');
  });

  test('con el foco dentro del contenido, las teclas son del contenido', async ({ page }) => {
    const address = panel(page, 'p-aviso').getByTestId('address');
    await address.fill('Eje Central 13');
    const before = await savedLayout(page);

    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Alt+Enter');
    expect(await savedLayout(page)).toEqual(before);
    await expect(address).toBeFocused();
    // Mayús+flecha ha hecho lo suyo en el campo: seleccionar.
    expect(await address.evaluate((input) => /** @type {HTMLInputElement} */ (input).selectionStart)).toBe(0);

    // F6 sí sale de él: cambiar de grupo vale en cualquier parte del dock.
    await page.keyboard.press('F6');
    await expect(address).not.toBeFocused();
  });
});
