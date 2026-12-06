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

/**
 * Espera a que lo que se enseña al arrastrar ocupe ese rectángulo. Llega a él
 * con una transición corta.
 *
 * @param {Page} page
 * @param {{ x: number, y: number, width: number, height: number }} expected
 */
async function expectOverlayAt(page, expected) {
  await expect(async () => {
    expect(await dropOverlay(page).boundingBox()).toEqual(expected);
  }).toPass({ timeout: 2000 });
}

test.describe('arrastrar pestañas', () => {
  test('al centro de otro grupo: el panel pasa a ese grupo', async ({ page }) => {
    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))));

    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expect(cells(page)).toHaveCount(4);
    await expect(page.getByTestId('status')).toHaveText('4 grupos · activo: mapa');
    await expectPanelsAligned(page);
  });

  test('a un lado de otro grupo: el panel abre un hueco nuevo con la mitad del sitio', async ({ page }) => {
    const lista = await cellBox(page, 'lista');

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'lista')), 0.9, 0.5));

    await expect(cells(page)).toHaveCount(5);
    const added = await boxOf(page.locator('.dock-grid-cell-active'));
    const shrunk = await cellBox(page, 'lista');
    expect(shrunk.width + added.width).toBe(lista.width);
    expect(added.x).toBe(shrunk.x + shrunk.width);
    expect(added.height).toBe(lista.height);
    await expect(page.locator('.dock-grid-cell-active .dock-tab-title')).toHaveText(['Eventos']);
    await expectPanelsAligned(page);
  });

  test('debajo de su propio grupo: lo parte en dos', async ({ page }) => {
    const detalle = await cellBox(page, 'detalle');

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'detalle')), 0.5, 0.9));

    await expect(cells(page)).toHaveCount(5);
    const added = await boxOf(page.locator('.dock-grid-cell-active'));
    expect(added.width).toBe(detalle.width);
    expect(added.y + added.height).toBe(detalle.y + detalle.height);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle']);
    await expectPanelsAligned(page);
  });

  test('dentro de su tira: las pestañas cambian de orden', async ({ page }) => {
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);

    // Pasada la mitad de la otra pestaña.
    await dragTo(page, tab(page, 'p-detalle'), pointIn(await boxOf(tab(page, 'p-eventos')), 0.8));

    await expect(tabTitles(page, 'detalle')).toHaveText(['Eventos', 'Detalle']);
    await expect(cells(page)).toHaveCount(4);
    expect((await savedLayout(page)).root.children[1].children[1].panels.map((/** @type {any} */ p) => p.id)).toEqual([
      'p-eventos',
      'p-detalle',
    ]);
  });

  test('a la tira de otro grupo: el panel cae entre sus pestañas', async ({ page }) => {
    // Antes de la mitad de la pestaña del mapa.
    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(tab(page, 'p-mapa')), 0.2));

    await expect(tabTitles(page, 'mapa')).toHaveText(['Eventos', 'Mapa']);
    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expectPanelsAligned(page);
  });

  test('pulsar una pestaña y moverla apenas no es un arrastre', async ({ page }) => {
    const eventos = pointIn(await boxOf(tab(page, 'p-eventos')));

    await page.mouse.move(eventos.x, eventos.y);
    await page.mouse.down();
    await page.mouse.move(eventos.x + 2, eventos.y + 1);

    await expect(dropOverlay(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expect(panel(page, 'p-eventos')).toBeVisible();
  });
});

test.describe('lo que se ve al arrastrar', () => {
  test('enseña el hueco donde caería el panel, y el layout no cambia hasta soltar', async ({ page }) => {
    const mapa = await cellBox(page, 'mapa');

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa')), 0.5, 0.9), { drop: false });

    await expectOverlayAt(page, { x: mapa.x, y: mapa.y + mapa.height / 2, width: mapa.width, height: mapa.height / 2 });
    await expect(page.locator('.dock-drag-ghost')).toHaveText('Eventos');
    await expect(page.locator('.dock-root')).toHaveClass(/dock-dragging/);
    await expect(cells(page)).toHaveCount(4);

    await page.mouse.up();

    await expect(dropOverlay(page)).toHaveCount(0);
    await expect(page.locator('.dock-drag-ghost')).toHaveCount(0);
    await expect(page.locator('.dock-root')).not.toHaveClass(/dock-dragging/);
    await expect(cells(page)).toHaveCount(5);
    // El grupo nuevo ocupa justo lo que se enseñaba.
    expect(await boxOf(page.locator('.dock-grid-cell-active'))).toEqual({
      x: mapa.x,
      y: mapa.y + mapa.height / 2,
      width: mapa.width,
      height: mapa.height / 2,
    });
  });

  test('sobre una tira de pestañas enseña una marca en el punto de inserción', async ({ page }) => {
    const mapaTab = await boxOf(tab(page, 'p-mapa'));

    await dragTo(page, tab(page, 'p-eventos'), pointIn(mapaTab, 0.8), { drop: false });

    await expect(dropOverlay(page)).toHaveClass(/dock-drop-overlay-insert/);
    // Justo después de la pestaña del mapa.
    await expectOverlayAt(page, { x: mapaTab.x + mapaTab.width - 1, y: mapaTab.y, width: 2, height: mapaTab.height });
    await page.mouse.up();
    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
  });

  test('la etiqueta sigue al puntero', async ({ page }) => {
    const target = pointIn(await boxOf(body(page, 'mapa')));

    await dragTo(page, tab(page, 'p-eventos'), target, { drop: false });

    const ghost = await boxOf(page.locator('.dock-drag-ghost'));
    expect(ghost.x).toBeGreaterThan(target.x);
    expect(ghost.x).toBeLessThan(target.x + 30);
    expect(ghost.y).toBeGreaterThan(target.y);
    expect(ghost.y).toBeLessThan(target.y + 30);
    await page.mouse.up();
  });

  test('con los grupos separados, lo que se enseña deja la misma separación', async ({ page }) => {
    await page.getByTestId('spaced').check();
    const group = await boxOf(cell(page, 'mapa').locator('.dock-group'));

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))), { drop: false });

    await expect(async () => {
      // El rectángulo visible es el pseudoelemento, que queda dentro del relleno.
      const inner = await dropOverlay(page).evaluate((element) => {
        const box = element.getBoundingClientRect();
        const padding = parseFloat(getComputedStyle(element).paddingLeft);
        return { x: box.x + padding, y: box.y + padding, width: box.width - 2 * padding, height: box.height - 2 * padding };
      });
      expect(inner).toEqual(group);
    }).toPass({ timeout: 2000 });
    await page.mouse.up();
  });
});

test.describe('cancelar un arrastre', () => {
  test('Escape lo cancela y el layout se queda como estaba', async ({ page }) => {
    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))), { drop: false });
    await expect(dropOverlay(page)).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(dropOverlay(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa']);
    await expect(cells(page)).toHaveCount(4);
  });

  test('soltar fuera del dock no cambia nada', async ({ page }) => {
    const toolbar = await boxOf(page.locator('.demo-toolbar'));

    await dragTo(page, tab(page, 'p-eventos'), pointIn(toolbar), { drop: false });
    await expect(dropOverlay(page)).toBeHidden();
    await page.mouse.up();

    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    await expect(cells(page)).toHaveCount(4);
  });

  test('con el arrastre desactivado, las pestañas no se arrastran', async ({ page }) => {
    await page.getByTestId('dnd').uncheck();

    await dragTo(page, tab(page, 'p-eventos'), pointIn(await boxOf(body(page, 'mapa'))), { drop: false });
    await expect(dropOverlay(page)).toHaveCount(0);
    await page.mouse.up();

    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    // Pulsar la pestaña sigue enseñando su panel.
    await expect(panel(page, 'p-eventos')).toBeVisible();
  });
});

test.describe('arrastrar grupos', () => {
  test('desde el hueco libre de su tira, el grupo se mueve con todas sus pestañas', async ({ page }) => {
    const strip = await boxOf(cell(page, 'detalle').locator('.dock-tabs'));
    const lista = await cellBox(page, 'lista');

    // A la derecha de las pestañas, donde la tira está vacía.
    await page.mouse.move(strip.x + strip.width - 20, strip.y + strip.height / 2);
    await page.mouse.down();
    const target = pointIn(await boxOf(body(page, 'lista')), 0.5, 0.9);
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await expect(page.locator('.dock-drag-ghost')).toHaveText('Detalle +1');
    await page.mouse.up();

    await expect(cells(page)).toHaveCount(4);
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Eventos']);
    const detalle = await cellBox(page, 'detalle');
    expect(detalle.x).toBe(lista.x);
    expect(detalle.width).toBe(lista.width);
    expect(detalle.y + detalle.height).toBe(lista.y + lista.height);
    await expectPanelsAligned(page);
  });

  test('por su cabecera propia hasta el borde inferior del dock, sin recargar su iframe', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    const dock = await boxOf(page.locator('.dock-root'));

    await dragTo(page, cell(page, 'camaras').locator('.demo-camera-title'), {
      x: dock.x + dock.width / 2,
      y: dock.y + dock.height - 5,
    });

    // El grupo ocupa todo el borde inferior del layout.
    const camaras = await cellBox(page, 'camaras');
    expect(camaras.x).toBe(dock.x);
    expect(camaras.width).toBe(dock.width);
    expect(camaras.y + camaras.height).toBe(dock.y + dock.height);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });

  test('el botón de una cabecera propia no arrastra: cierra', async ({ page }) => {
    const close = cell(page, 'camaras').locator('.demo-camera-header button');

    await dragTo(page, close, pointIn(await boxOf(body(page, 'mapa'))), { drop: false });
    await expect(dropOverlay(page)).toHaveCount(0);
    await page.mouse.up();

    await expect(cells(page)).toHaveCount(4);
  });
});

test.describe('arrastrar por encima de iframes', () => {
  test('se puede soltar encima de un iframe', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    const camera = await boxOf(panel(page, 'p-camara'));

    await dragTo(page, tab(page, 'p-eventos'), pointIn(camera));

    // La cabecera de la cámara intercambia: `Eventos` ocupa su sitio y la
    // cámara pasa al grupo del que venía, sin recargarse.
    await expect(cell(page, 'camaras').locator('.demo-camera-title')).toHaveText('Eventos');
    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Cámara']);
    await expect(panel(page, 'p-eventos')).toBeVisible();
    await expect(panel(page, 'p-camara')).toBeVisible();
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });

  test('una cámara se arrastra por su asa, sin recargarse', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    const lista = await cellBox(page, 'lista');

    await dragTo(page, panel(page, 'p-camara').locator('.demo-grip'), pointIn(await boxOf(body(page, 'lista')), 0.5, 0.9));

    const camaras = await cellBox(page, 'camaras');
    expect(camaras.x).toBe(lista.x);
    expect(camaras.y + camaras.height).toBe(lista.y + lista.height);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });
});

test.describe('cabecera propia que intercambia', () => {
  test('soltar una pestaña sobre la cabecera de la cámara las intercambia', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-camara');
    await frame.evaluate('window.marca = "intacto"');
    const camaras = await cellBox(page, 'camaras');
    const header = await boxOf(cell(page, 'camaras').locator('.demo-camera-header'));

    await dragTo(page, tab(page, 'p-mapa'), pointIn(header), { drop: false });
    // No enseña una marca entre pestañas: enseña el hueco entero del grupo.
    await expectOverlayAt(page, camaras);
    await page.mouse.up();

    await expect(cell(page, 'camaras').locator('.demo-camera-title')).toHaveText('Mapa');
    await expect(tabTitles(page, 'mapa')).toHaveText(['Cámara']);
    await expect(cells(page)).toHaveCount(4);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });

  test('un panel nuevo no tiene con qué intercambiarse: sobre la cabecera cae al lado más cercano', async ({ page }) => {
    const camaras = await cellBox(page, 'camaras');
    const header = await boxOf(cell(page, 'camaras').locator('.demo-camera-header'));

    await dragTo(page, page.getByTestId('new-panel'), pointIn(header));

    // Encima de la cámara, con la mitad de su hueco: si es impar, un píxel va a uno de los dos.
    await expect(cells(page)).toHaveCount(5);
    const after = await cellBox(page, 'camaras');
    expect(Math.abs(after.height - camaras.height / 2)).toBeLessThan(1);
    expect(after.y + after.height).toBe(camaras.y + camaras.height);
    await expectPanelsAligned(page);
  });
});

test.describe('mosaico sin cabeceras', () => {
  test.beforeEach(async ({ page }) => {
    await page.getByTestId('mosaic').click();
    await expect(cells(page)).toHaveCount(4);
  });

  test('una cámara se mueve por su asa al lado de otra', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-cam-1');
    await frame.evaluate('window.marca = "intacto"');

    await dragTo(page, panel(page, 'p-cam-1').locator('.demo-grip'), pointIn(await cellBox(page, 'cam-4'), 0.9, 0.5));

    await expect(cells(page)).toHaveCount(4);
    const moved = await cellBox(page, 'cam-1');
    const neighbor = await cellBox(page, 'cam-4');
    expect(moved.y).toBe(neighbor.y);
    expect(moved.x).toBe(neighbor.x + neighbor.width);
    expect(await frame.evaluate('window.marca')).toBe('intacto');
    await expectPanelsAligned(page);
  });

  test('en el centro de otra cámara, las dos se intercambian sin recargarse', async ({ page }) => {
    const first = await cameraFrame(page, 'p-cam-1');
    const fourth = await cameraFrame(page, 'p-cam-4');
    await first.evaluate('window.marca = "una"');
    await fourth.evaluate('window.marca = "cuatro"');
    const target = await cellBox(page, 'cam-4');
    const before = { first: await boxOf(panel(page, 'p-cam-1')), fourth: await boxOf(panel(page, 'p-cam-4')) };
    const tiles = await Promise.all(['cam-1', 'cam-2', 'cam-3', 'cam-4'].map((id) => cellBox(page, id)));

    await dragTo(page, panel(page, 'p-cam-1').locator('.demo-grip'), pointIn(target), { drop: false });
    // Lo que se enseña es el hueco entero de la cámara de destino.
    await expectOverlayAt(page, target);
    await page.mouse.up();

    // Cada cámara ocupa el sitio de la otra.
    await expect(async () => {
      expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(before.fourth);
      expect(await boxOf(panel(page, 'p-cam-4'))).toEqual(before.first);
    }).toPass({ timeout: 2000 });
    // El mosaico es el mismo: ningún hueco se ha movido ni se ha partido.
    expect(await Promise.all(['cam-1', 'cam-2', 'cam-3', 'cam-4'].map((id) => cellBox(page, id)))).toEqual(tiles);
    await expect(page.locator('.dock-panel:not(.dock-panel-hidden)')).toHaveCount(4);
    expect(await first.evaluate('window.marca')).toBe('una');
    expect(await fourth.evaluate('window.marca')).toBe('cuatro');
    await expectPanelsAligned(page);
  });

  test('con «Solo intercambiar», una cámara no abre huecos nuevos pero sí cambia de sitio con otra', async ({ page }) => {
    await page.getByTestId('swap-only').check();
    const layout = await savedLayout(page);
    const target = await cellBox(page, 'cam-4');
    const grip = panel(page, 'p-cam-1').locator('.demo-grip');

    // A un lado de otra cámara no se puede soltar: no enseña ningún sitio.
    await dragTo(page, grip, pointIn(target, 0.9, 0.5), { drop: false });
    await expect(page.locator('.dock-drag-ghost')).toBeVisible();
    await expect(dropOverlay(page)).toBeHidden();
    await page.mouse.up();
    expect(await savedLayout(page)).toEqual(layout);

    // En su centro, sí.
    await dragTo(page, grip, pointIn(target));
    await expect(async () => {
      expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(target);
    }).toPass({ timeout: 2000 });
    await expect(cells(page)).toHaveCount(4);
    await expectPanelsAligned(page);
  });
});

test.describe('con el dedo', () => {
  test.use({ hasTouch: true });

  /**
   * Arrastra un dedo de un punto a otro, con eventos táctiles de verdad.
   *
   * @param {Page} page
   * @param {{ x: number, y: number }} from
   * @param {{ x: number, y: number }} to
   */
  async function swipe(page, from, to) {
    const client = await page.context().newCDPSession(page);
    /** @param {'touchStart' | 'touchMove' | 'touchEnd'} type @param {{ x: number, y: number }[]} touchPoints */
    const touch = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });

    await touch('touchStart', [from]);
    for (let step = 1; step <= 8; step += 1) {
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 }]);
    }
    await touch('touchEnd', []);
  }

  test('una pestaña se arrastra a otro grupo', async ({ page }) => {
    const from = pointIn(await boxOf(tab(page, 'p-eventos')));

    await swipe(page, from, pointIn(await boxOf(body(page, 'mapa'))));

    await expect(tabTitles(page, 'mapa')).toHaveText(['Mapa', 'Eventos']);
    await expect(dropOverlay(page)).toHaveCount(0);
    await expectPanelsAligned(page);
  });

  test('una cámara se arrastra por su asa en el mosaico', async ({ page }) => {
    await page.getByTestId('mosaic').click();
    await expect(cells(page)).toHaveCount(4);
    const from = pointIn(await boxOf(panel(page, 'p-cam-1').locator('.demo-grip')));

    await swipe(page, from, pointIn(await cellBox(page, 'cam-4'), 0.9, 0.5));

    const moved = await cellBox(page, 'cam-1');
    const neighbor = await cellBox(page, 'cam-4');
    expect(moved.y).toBe(neighbor.y);
    expect(moved.x).toBe(neighbor.x + neighbor.width);
  });

  test('dos cámaras del mosaico se intercambian', async ({ page }) => {
    await page.getByTestId('mosaic').click();
    await expect(cells(page)).toHaveCount(4);
    const from = pointIn(await boxOf(panel(page, 'p-cam-1').locator('.demo-grip')));
    const before = { first: await boxOf(panel(page, 'p-cam-1')), fourth: await boxOf(panel(page, 'p-cam-4')) };

    await swipe(page, from, pointIn(await cellBox(page, 'cam-4')));

    await expect(async () => {
      expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(before.fourth);
      expect(await boxOf(panel(page, 'p-cam-4'))).toEqual(before.first);
    }).toPass({ timeout: 2000 });
  });
});

test.describe('paneles nuevos', () => {
  test('un panel nuevo se arrastra desde fuera del dock y se añade al soltarlo', async ({ page }) => {
    const lista = await cellBox(page, 'lista');

    await dragTo(page, page.getByTestId('new-panel'), pointIn(await boxOf(body(page, 'lista')), 0.5, 0.9));

    await expect(cells(page)).toHaveCount(5);
    const added = await boxOf(page.locator('.dock-grid-cell-active'));
    expect(added.x).toBe(lista.x);
    expect(added.y + added.height).toBe(lista.y + lista.height);
    await expect(page.locator('.dock-grid-cell-active .dock-tab-title')).toHaveText(['Panel 1']);
    await expectPanelsAligned(page);
  });

  test('una cámara nueva cae entre las pestañas de un grupo', async ({ page }) => {
    await dragTo(page, page.getByTestId('new-camera'), pointIn(await boxOf(tab(page, 'p-eventos')), 0.2));

    await expect(tabTitles(page, 'detalle')).toHaveText(['Detalle', 'Cámara nueva 1', 'Eventos']);
    await expect(page.locator('.dock-panel iframe')).toHaveCount(2);
    await expectPanelsAligned(page);
  });

  test('si no se suelta en el dock, no se añade nada', async ({ page }) => {
    const chip = await boxOf(page.getByTestId('new-panel'));

    await dragTo(page, page.getByTestId('new-panel'), { x: chip.x + 200, y: chip.y + chip.height / 2 });

    await expect(cells(page)).toHaveCount(4);
    await expect(page.locator('.dock-tab')).toHaveCount(4);
  });
});
