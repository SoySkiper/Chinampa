import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  cellBox,
  cells,
  dragSash,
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

test.beforeEach(async ({ page }) => {
  await openPlayground(page);
});

test.describe('contenido de los paneles', () => {
  test('el contenido tapa justo la zona de contenido de su grupo, debajo de la cabecera', async ({ page }) => {
    await expectPanelsAligned(page);

    const lista = await cellBox(page, 'lista');
    const content = await boxOf(panel(page, 'p-lista'));
    expect(content.y).toBe(lista.y + 32);
    expect(content.height).toBe(lista.height - 32);
    expect(content.width).toBe(lista.width);
  });

  test('el contenido de todos los paneles vive en una sola capa, fuera de los grupos', async ({ page }) => {
    await expect(page.locator('.dock-root > .dock-panels > .dock-panel')).toHaveCount(4);
    await expect(page.locator('.dock-grid .dock-panel')).toHaveCount(0);
  });

  test('cada panel recibe el tamaño de su hueco', async ({ page }) => {
    const { width, height } = await boxOf(panel(page, 'p-mapa'));

    await expect(panel(page, 'p-mapa').locator('.demo-size')).toHaveText(`${width} × ${height}`);
  });

  test('al arrastrar un sash, el contenido sigue a su grupo', async ({ page }) => {
    await dragSash(page, page.locator('.dock-sash-vertical'), 0, -60);

    await expectPanelsAligned(page);
    const { width, height } = await boxOf(panel(page, 'p-detalle'));
    await expect(panel(page, 'p-detalle').locator('.demo-size')).toHaveText(`${width} × ${height}`);
  });

  test('un sash se puede arrastrar por encima de un iframe', async ({ page }) => {
    const camaras = await cellBox(page, 'camaras');

    // Hacia la derecha: el ratón pasa todo el rato por encima de la cámara.
    await dragSash(page, page.locator('.dock-sash-horizontal').nth(1), 120, 0);

    expect((await cellBox(page, 'camaras')).width).toBe(camaras.width - 120);
    await expectPanelsAligned(page);
  });

  test('al cambiar el tamaño de la ventana, el contenido sigue a su grupo', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 500 });

    await expect.poll(async () => (await boxOf(page.locator('.dock-root'))).width).toBe(900);
    await expectPanelsAligned(page);
  });
});

test.describe('pestañas', () => {
  test('pulsar una pestaña pone su panel a la vista', async ({ page }) => {
    await expect(panel(page, 'p-detalle')).toBeVisible();
    // El contenido de un panel no se crea hasta que se ve por primera vez.
    await expect(panel(page, 'p-eventos')).toHaveCount(0);

    await tab(page, 'p-eventos').click();

    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expect(panel(page, 'p-detalle')).toBeHidden();
    await expect(tab(page, 'p-eventos')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'p-detalle')).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'detalle');
    await expectPanelsAligned(page);
  });

  test('una pestaña se elige también con el teclado', async ({ page }) => {
    await tab(page, 'p-eventos').focus();
    await page.keyboard.press('Enter');

    await expect(panel(page, 'p-eventos')).toBeVisible();
  });

  test('el botón de una pestaña cierra su panel', async ({ page }) => {
    await tab(page, 'p-eventos').hover();
    await tab(page, 'p-eventos').getByRole('button', { name: 'Cerrar Eventos' }).click();

    await expect(tab(page, 'p-eventos')).toHaveCount(0);
    await expect(tab(page, 'p-detalle')).toBeVisible();
    await expect(cells(page)).toHaveCount(4);
  });

  test('cerrar la última pestaña de un grupo quita el grupo', async ({ page }) => {
    const mapa = await cellBox(page, 'mapa');
    const detalle = await cellBox(page, 'detalle');

    await tab(page, 'p-mapa').getByRole('button').click();

    await expect(cells(page)).toHaveCount(3);
    await expect(panel(page, 'p-mapa')).toHaveCount(0);
    expect((await cellBox(page, 'detalle')).height).toBe(mapa.height + detalle.height);
    await expectPanelsAligned(page);
  });

  test('una pestaña nueva queda a la vista en el grupo activo', async ({ page }) => {
    await focusGroup(page, 'mapa');

    await page.getByTestId('add-tab').click();

    await expect(cell(page, 'mapa').locator('.dock-tab')).toHaveCount(2);
    await expect(cell(page, 'mapa').locator('.dock-tab-active')).toHaveText(/Panel 1/);
    await expect(panel(page, 'p-mapa')).toBeHidden();
    await expectPanelsAligned(page);
  });

  test('con muchas pestañas, la cabecera no se sale de su grupo', async ({ page }) => {
    await focusGroup(page, 'lista');
    for (let index = 0; index < 8; index += 1) await page.getByTestId('add-tab').click();

    const lista = await cellBox(page, 'lista');
    const header = await boxOf(cell(page, 'lista').locator('.dock-group-header'));
    expect(header.width).toBe(lista.width);
    expect(header.height).toBe(32);
    await expectPanelsAligned(page);
  });

  test('las pestañas que no caben no encogen hasta no leerse: la tira se desplaza hasta la que está a la vista', async ({
    page,
  }) => {
    const more = cell(page, 'lista').locator('.dock-tabs-more');
    await expect(more).toBeHidden();

    await focusGroup(page, 'lista');
    for (let index = 0; index < 8; index += 1) await page.getByTestId('add-tab').click();

    await expect(more).toBeVisible();
    const strip = await boxOf(cell(page, 'lista').locator('.dock-tabs'));
    const active = await boxOf(cell(page, 'lista').locator('.dock-tab-active'));
    expect(active.width).toBeGreaterThanOrEqual(80);
    expect(active.x).toBeGreaterThanOrEqual(strip.x);
    expect(active.x + active.width).toBeLessThanOrEqual(strip.x + strip.width + 0.5);
  });

  test('la lista de pestañas lleva a cualquiera, también a las que no se ven', async ({ page }) => {
    await focusGroup(page, 'lista');
    for (let index = 0; index < 8; index += 1) await page.getByTestId('add-tab').click();
    const more = cell(page, 'lista').locator('.dock-tabs-more');
    await expect(more.locator('option')).toHaveCount(9);
    await expect(tab(page, 'p-lista')).not.toBeInViewport();

    await more.selectOption('p-lista');

    await expect(tab(page, 'p-lista')).toHaveClass(/dock-tab-active/);
    await expect(panel(page, 'p-lista')).toBeVisible();
    const strip = await boxOf(cell(page, 'lista').locator('.dock-tabs'));
    expect((await boxOf(tab(page, 'p-lista'))).x).toBe(strip.x);
  });

  test('la rueda del ratón desplaza la tira', async ({ page }) => {
    await focusGroup(page, 'lista');
    for (let index = 0; index < 8; index += 1) await page.getByTestId('add-tab').click();
    const strip = cell(page, 'lista').locator('.dock-tabs');
    const before = await strip.evaluate((element) => element.scrollLeft);
    expect(before).toBeGreaterThan(0);

    await strip.hover();
    await page.mouse.wheel(0, -1000);

    await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBe(0);
  });

  test('con la tira llena, el grupo se coge del hueco que queda junto a la lista', async ({ page }) => {
    await focusGroup(page, 'lista');
    for (let index = 0; index < 8; index += 1) await page.getByTestId('add-tab').click();
    const more = await boxOf(cell(page, 'lista').locator('.dock-tabs-more'));
    const target = pointIn(await boxOf(body(page, 'mapa')), 0.5, 0.9);

    await page.mouse.move(more.x + more.width + 10, more.y + more.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });

    await expect(page.locator('.dock-drag-ghost')).toBeVisible();
    await expect(dropOverlay(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});

test.describe('contenido que no se recarga', () => {
  test('pasar un panel a otro grupo no recarga su iframe ni lo cambia de sitio en el DOM', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await page.evaluate('document.querySelector(\'[data-panel-id="p-camara"]\').marca = "mismo nodo"');
    await focusGroup(page, 'camaras');

    // El grupo siguiente al de las cámaras, que es el último, es la lista.
    await page.getByTestId('move-panel').click();

    await expect(cells(page)).toHaveCount(3);
    await expect(cell(page, 'lista').locator('.dock-tab')).toHaveText(['Lista×', 'Cámara×']);
    await expectPanelsAligned(page);
    expect(await boxOf(panel(page, 'p-camara'))).toEqual(await boxOf(body(page, 'lista')));

    expect(await frame.evaluate('window.marca')).toBe('intacto');
    expect(await page.evaluate('document.querySelector(\'.dock-panel[data-panel-id="p-camara"]\').marca')).toBe(
      'mismo nodo',
    );
  });

  test('cambiar de pestaña y volver no recarga el iframe', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await focusGroup(page, 'camaras');
    await page.getByTestId('move-panel').click();
    await expect(panel(page, 'p-camara')).toBeVisible();

    await tab(page, 'p-lista').click();
    await expect(panel(page, 'p-camara')).toBeHidden();
    await tab(page, 'p-camara').click();
    await expect(panel(page, 'p-camara')).toBeVisible();

    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });

  test('pulsar dentro de un iframe da el foco a su grupo', async ({ page }) => {
    await cameraFrame(page, 'p-camara');
    await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'lista');

    const camera = await boxOf(panel(page, 'p-camara'));
    await page.mouse.click(camera.x + camera.width / 2, camera.y + camera.height / 2);

    await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', 'camaras');
  });
});

test.describe('foco entre iframes', () => {
  test('con el foco dentro de un iframe, pulsar en otro iframe da el foco a su grupo', async ({ page }) => {
    await page.getByTestId('mosaic').click();
    for (const number of [1, 2, 3, 4]) await cameraFrame(page, `p-cam-${number}`);

    // La ventana solo pierde el foco con la primera pulsación: la segunda va
    // de un iframe a otro.
    for (const number of [2, 3, 1]) {
      const camera = await boxOf(panel(page, `p-cam-${number}`));
      await page.mouse.click(camera.x + camera.width / 2, camera.y + camera.height / 2);
      await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', `cam-${number}`);
    }
  });

  test('con el foco dentro de un iframe, pulsar un panel normal da el foco a su grupo', async ({ page }) => {
    await focusGroup(page, 'camaras');

    await focusGroup(page, 'mapa');

    await expect(page.getByTestId('status')).toHaveText('4 grupos · activo: mapa');
  });
});

test.describe('cabeceras', () => {
  test('un grupo puede usar una cabecera propia en lugar de las pestañas', async ({ page }) => {
    const header = cell(page, 'camaras').locator('.dock-group-header');

    await expect(header.locator('.demo-camera-header')).toHaveText('Cámara×');
    await expect(cell(page, 'camaras').locator('.dock-tabs')).toHaveCount(0);
    expect((await boxOf(header)).height).toBe(32);
    const { width } = await cellBox(page, 'camaras');
    expect((await boxOf(header)).width).toBe(width);
    // La cabecera propia llega hasta la zona de acciones, que va a continuación.
    const actions = await boxOf(header.locator('.dock-group-actions'));
    expect((await boxOf(header.locator('.demo-camera-header'))).width).toBe(width - actions.width);
  });

  test('la cabecera propia recibe los cambios de su grupo', async ({ page }) => {
    await focusGroup(page, 'mapa');
    await page.getByTestId('move-panel').click();
    await expect(cells(page)).toHaveCount(3);

    // `p-mapa` ha pasado al grupo siguiente, el de detalle; de ahí, a las cámaras.
    await page.getByTestId('move-panel').click();

    await expect(cell(page, 'camaras').locator('.demo-camera-title')).toHaveText('Mapa (+1)');
    await expect(panel(page, 'p-camara')).toBeHidden();
    await expectPanelsAligned(page);
  });

  test('sin cabecera, el contenido ocupa todo el hueco del grupo', async ({ page }) => {
    await focusGroup(page, 'mapa');

    await page.getByTestId('header').selectOption('none');

    await expect(cell(page, 'mapa').locator('.dock-group-header')).toHaveCount(0);
    expect(await boxOf(panel(page, 'p-mapa'))).toEqual(await cellBox(page, 'mapa'));
    await expectPanelsAligned(page);
    expect((await savedLayout(page)).root.children[1].children[0].header).toBe('none');
  });

  test('un grupo puede cambiar de cabecera sin recargar su contenido', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    await focusGroup(page, 'camaras');

    await page.getByTestId('header').selectOption('tabs');

    await expect(cell(page, 'camaras').locator('.demo-camera-header')).toHaveCount(0);
    await expect(tab(page, 'p-camara')).toBeVisible();
    await expectPanelsAligned(page);

    await page.getByTestId('header').selectOption('none');

    expect(await boxOf(panel(page, 'p-camara'))).toEqual(await cellBox(page, 'camaras'));
    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });

  test('el mosaico de cámaras no tiene cabeceras y cada cámara llena su hueco', async ({ page }) => {
    await page.getByTestId('mosaic').click();

    await expect(cells(page)).toHaveCount(4);
    await expect(page.locator('.dock-group-header')).toHaveCount(0);
    await expect(page.locator('.dock-panel iframe')).toHaveCount(4);
    for (const number of [1, 2, 3, 4]) {
      expect(await boxOf(panel(page, `p-cam-${number}`))).toEqual(await cellBox(page, `cam-${number}`));
    }
  });

  test('al cambiar el alto de la cabecera desde el CSS, el contenido se recoloca solo', async ({ page }) => {
    await page.addStyleTag({ content: '.dock-root { --dock-header-height: 48px; }' });

    const lista = await cellBox(page, 'lista');
    await expect.poll(async () => (await boxOf(panel(page, 'p-lista'))).y).toBe(lista.y + 48);
    await expectPanelsAligned(page);
  });
});

test.describe('API del dock', () => {
  test('avisa de los paneles que entran y salen, y del panel activo', async ({ page }) => {
    const events = page.getByTestId('events');
    await expect(events).toHaveText('entran 0 · salen 0 · panel activo: Lista');

    await page.getByTestId('add-tab').click();
    await expect(events).toHaveText('entran 1 · salen 0 · panel activo: Panel 1');

    await tab(page, 'p-lista').locator('.dock-tab-close').click();
    await expect(events).toHaveText('entran 1 · salen 1 · panel activo: Panel 1');

    await tab(page, 'p-eventos').click();
    await expect(events).toHaveText('entran 1 · salen 1 · panel activo: Eventos');

    // Al cargar otro layout salen los cinco que había y entran las cuatro cámaras.
    await page.getByTestId('mosaic').click();
    await expect(events).toHaveText('entran 5 · salen 6 · panel activo: Cámara 1');
  });

  test('`addPanel` devuelve el panel con su id, y `JSON.stringify(dock)` guarda el layout', async ({ page }) => {
    /** @type {any} */
    const result = await page.evaluate(`(() => {
      const { dock } = window.chinampa;
      const added = dock.addPanel({ title: 'Desde la API', component: 'texto' }, { groupId: 'mapa' });
      return {
        added,
        group: dock.findPanel(added.id)?.group.id,
        active: dock.activePanel?.id,
        panels: dock.panels.length,
        saved: JSON.parse(JSON.stringify(dock)),
      };
    })()`);

    expect(result.added).toEqual({ id: expect.any(String), title: 'Desde la API', component: 'texto' });
    expect(result.group).toBe('mapa');
    expect(result.active).toBe(result.added.id);
    expect(result.panels).toBe(6);
    expect(result.saved).toEqual(await savedLayout(page));
    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Desde la API']);
    await expect(panel(page, result.added.id)).toBeVisible();
    await expectPanelsAligned(page);
  });
});

test.describe('separación entre grupos', () => {
  test('con `--dock-gap`, los grupos se separan y el contenido se recoloca solo', async ({ page }) => {
    const before = await cellBox(page, 'lista');

    await page.getByTestId('spaced').check();

    // La separación no cambia el reparto: es relleno dentro de cada hueco.
    expect(await cellBox(page, 'lista')).toEqual(before);
    const group = await boxOf(cell(page, 'lista').locator('.dock-group'));
    expect(group).toEqual({ x: before.x + 4, y: before.y + 4, width: before.width - 8, height: before.height - 8 });
    await expectPanelsAligned(page);

    // Entre dos grupos vecinos quedan los 8 píxeles enteros.
    const mapa = await boxOf(cell(page, 'mapa').locator('.dock-group'));
    expect(mapa.x - (group.x + group.width)).toBe(8);
  });

  test('en un mosaico sin cabeceras, cada cámara queda separada de las demás', async ({ page }) => {
    await page.getByTestId('mosaic').click();
    await page.getByTestId('spaced').check();

    await expectPanelsAligned(page);
    const first = await boxOf(panel(page, 'p-cam-1'));
    const second = await boxOf(panel(page, 'p-cam-2'));
    expect(second.x - (first.x + first.width)).toBe(8);
  });
});
