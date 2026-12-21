import { expect, test } from '@playwright/test';
import {
  body,
  boxOf,
  cameraFrame,
  cell,
  cellBox,
  dragSash,
  dragTo,
  focusGroup,
  panel,
  pointIn,
  tab,
} from './helpers.js';

/** @typedef {import('@playwright/test').Page} Page */

/**
 * Abre la demo de React y espera al primer layout del dock.
 *
 * @param {Page} page
 */
async function openReact(page) {
  await page.goto('/react.html');
  await expect(cell(page, 'notas')).toHaveAttribute('style', /width/);
}

/**
 * Botón de un panel `contador`, que cuenta sus pulsaciones en su estado.
 *
 * @param {Page} page
 * @param {string} id Id del panel.
 */
const count = (page, id) => panel(page, id).getByTestId('count');

/**
 * Cabecera de React de una cámara.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
const cameraHeader = (page, id) => cell(page, id).locator('.demo-camera-header');

/** @param {Page} page */
const status = (page) => page.getByTestId('status');

test.beforeEach(async ({ page }) => {
  await openReact(page);
});

test('pinta cada panel y cada cabecera con su componente de React', async ({ page }) => {
  await expect(count(page, 'p-notas')).toHaveText('Pulsado 0 veces');
  await expect(panel(page, 'p-mapa').getByTestId('pick')).toBeVisible();
  await expect(panel(page, 'p-aviso').getByTestId('address')).toBeVisible();
  await expect(cameraHeader(page, 'cam-1')).toHaveText('Cámara 1□×');
  await cameraFrame(page, 'p-cam-2');

  // El componente ocupa todo el hueco de su panel sin pedirlo.
  const hole = await boxOf(body(page, 'notas'));
  expect(await boxOf(panel(page, 'p-notas').locator('.demo-content'))).toEqual(hole);
  // StrictMode monta el dock dos veces: solo queda el segundo.
  await expect(page.locator('.dock-root')).toHaveCount(1);
});

test.describe('estado de los paneles', () => {
  test('un panel conserva su estado al arrastrarlo a otro grupo', async ({ page }) => {
    await count(page, 'p-notas').click({ clickCount: 3 });
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 3 veces');

    await dragTo(page, tab(page, 'p-notas'), pointIn(await boxOf(body(page, 'aviso'))));

    await expect(cell(page, 'aviso').locator('.dock-tab[data-panel-id="p-notas"]')).toBeVisible();
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 3 veces');
    await count(page, 'p-notas').click();
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 4 veces');
  });

  test('lo conserva detrás de otra pestaña, y sabe que no está a la vista', async ({ page }) => {
    const note = panel(page, 'p-notas').getByTestId('note');
    await count(page, 'p-notas').click();
    await expect(note).toContainText('a la vista');

    await tab(page, 'p-tareas').click();
    await expect(panel(page, 'p-notas')).toBeHidden();
    await expect(note).toContainText('oculto');

    await tab(page, 'p-notas').click();
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 1 veces');
    await expect(note).toContainText('a la vista');
  });

  test('una cámara soltada sobre otra se intercambia con ella sin recargarse', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-cam-1');
    await frame.evaluate('window.marca = "intacto"');
    const before = { first: await cellBox(page, 'cam-1'), second: await cellBox(page, 'cam-2') };

    await dragTo(page, cameraHeader(page, 'cam-1'), pointIn(await boxOf(body(page, 'cam-2'))));

    await expect(async () => {
      expect(await cellBox(page, 'cam-1')).toEqual(before.second);
      expect(await cellBox(page, 'cam-2')).toEqual(before.first);
    }).toPass({ timeout: 2000 });
    await expect(cameraHeader(page, 'cam-1')).toHaveText('Cámara 1□×');
    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });
});

test.describe('árbol de React', () => {
  test('el contexto de la aplicación llega a los paneles', async ({ page }) => {
    await expect(panel(page, 'p-notas').getByTestId('note')).toContainText('Tema claro');

    await page.getByTestId('theme').click();

    await expect(panel(page, 'p-notas').getByTestId('note')).toContainText('Tema oscuro');
    await expect(panel(page, 'p-mapa').locator('.demo-content')).toHaveAttribute('data-theme', 'oscuro');
  });

  test('un panel avisa a otro por el bus del dock', async ({ page }) => {
    const address = panel(page, 'p-aviso').getByTestId('address');
    await expect(address).toHaveValue('');

    await panel(page, 'p-mapa').getByTestId('pick').click();
    await expect(address).toHaveValue('Av. Insurgentes Sur 1602');

    await panel(page, 'p-mapa').getByTestId('pick').click();
    await expect(address).toHaveValue('Calz. de Tlalpan 3465');
  });

  test('la barra, que está fuera del dock, sigue al layout', async ({ page }) => {
    await expect(status(page)).toHaveText('6 paneles · activo: Notas');

    await page.getByTestId('add-counter').click();
    await expect(status(page)).toHaveText('7 paneles · activo: Contador');

    await panel(page, 'p-mapa').getByTestId('pick').click();
    await expect(status(page)).toHaveText('7 paneles · activo: Mapa');
    await expect(page.getByTestId('changes')).toHaveText('· 2 cambios');
  });
});

test.describe('cabeceras', () => {
  test('el botón de la cabecera cierra su cámara', async ({ page }) => {
    await cameraHeader(page, 'cam-2').getByTitle('Cerrar').click();

    await expect(cell(page, 'cam-2')).toHaveCount(0);
    await expect(status(page)).toContainText('5 paneles');
  });

  test('una cámara nueva sale con la cabecera de React', async ({ page }) => {
    await page.getByTestId('add-camera').click();

    await expect(status(page)).toHaveText('7 paneles · activo: Cámara 3');
    await expect(page.locator('.demo-camera-header')).toHaveCount(3);
    await expect(page.locator('.demo-camera-header').last()).toHaveText('Cámara 3□×');
  });
});

test.describe('ventanas flotantes', () => {
  /** @param {Page} page */
  const frames = (page) => page.locator('.dock-window');

  test('un panel conserva su estado al soltarlo con Mayús en una ventana, y al moverla', async ({ page }) => {
    await count(page, 'p-notas').click({ clickCount: 2 });
    const dock = await boxOf(page.locator('.dock-root'));
    const target = { x: dock.x + 420, y: dock.y + 160 };

    await page.keyboard.down('Shift');
    await dragTo(page, tab(page, 'p-notas'), target);
    await page.keyboard.up('Shift');

    await expect(frames(page).locator('.dock-tab-title')).toHaveText(['Notas']);
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 2 veces');

    // La ventana se mueve por el hueco libre de su cabecera.
    const before = await boxOf(frames(page));
    const strip = await boxOf(frames(page).locator('.dock-tabs'));
    const from = { x: strip.x + strip.width - 20, y: strip.y + strip.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + 50, { steps: 6 });
    await page.mouse.up();

    expect(await boxOf(frames(page))).toEqual({ ...before, x: before.x + 90, y: before.y + 50 });
    expect(await boxOf(panel(page, 'p-notas'))).toEqual(await boxOf(frames(page).locator('.dock-group-body')));
    await count(page, 'p-notas').click();
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 3 veces');
  });

  test('«Flotar» saca una cámara a una ventana sin recargarla, y su cabecera de React la mueve', async ({ page }) => {
    const frame = await cameraFrame(page, 'p-cam-1');
    await frame.evaluate('window.marca = "intacto"');

    await focusGroup(page, 'cam-1');
    await page.getByTestId('float').click();

    const header = frames(page).locator('.demo-camera-header');
    await expect(header).toHaveText('Cámara 1□×');
    expect(await frame.evaluate('window.marca')).toBe('intacto');

    const before = await boxOf(frames(page));
    const from = pointIn(await boxOf(header), 0.4, 0.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 70, from.y + 40, { steps: 6 });
    await page.mouse.up();

    expect(await boxOf(frames(page))).toEqual({ ...before, x: before.x + 70, y: before.y + 40 });
    await expect(header).toHaveText('Cámara 1□×');
    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });
});

test.describe('maximizar', () => {
  /** @param {Page} page */
  const dockBox = (page) => boxOf(page.locator('.dock-root'));

  test('el botón de la cabecera de una cámara la maximiza sin recargarla, y los demás paneles conservan su estado', async ({
    page,
  }) => {
    await count(page, 'p-notas').click({ clickCount: 2 });
    const frame = await cameraFrame(page, 'p-cam-1');
    await frame.evaluate('window.marca = "intacto"');
    const before = await cellBox(page, 'cam-1');
    const button = cameraHeader(page, 'cam-1').getByTestId('camera-maximize');

    await button.click();

    // La cabecera, que es de React, sigue al estado del layout.
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(async () => {
      expect(await cellBox(page, 'cam-1')).toEqual(await dockBox(page));
      expect(await boxOf(panel(page, 'p-cam-1'))).toEqual(await boxOf(body(page, 'cam-1')));
    }).toPass({ timeout: 2000 });
    await expect(status(page)).toHaveText('6 paneles · activo: Cámara 1 (maximizado)');
    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'true');
    await expect(count(page, 'p-notas')).toBeHidden();

    await button.click();

    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(status(page)).toHaveText('6 paneles · activo: Cámara 1');
    expect(await cellBox(page, 'cam-1')).toEqual(before);
    await expect(count(page, 'p-notas')).toHaveText('Pulsado 2 veces');
    expect(await frame.evaluate('window.marca')).toBe('intacto');
  });

  test('un doble clic en la cabecera de React también, y el botón de la barra la devuelve a su sitio', async ({
    page,
  }) => {
    const before = await cellBox(page, 'cam-2');

    await cameraHeader(page, 'cam-2').locator('.demo-camera-title').dblclick();

    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'true');
    await expect(async () => {
      expect(await cellBox(page, 'cam-2')).toEqual(await dockBox(page));
    }).toPass({ timeout: 2000 });

    await page.getByTestId('maximize').click();

    await expect(page.getByTestId('maximize')).toHaveAttribute('aria-pressed', 'false');
    expect(await cellBox(page, 'cam-2')).toEqual(before);
  });
});

test('`usePanelSize` da al componente el tamaño de su panel, y lo sigue', async ({ page }) => {
  const size = panel(page, 'p-mapa').getByTestId('size');
  const before = await boxOf(panel(page, 'p-mapa'));
  await expect(size).toHaveText(`${before.width} × ${before.height}`);
  // El componente conserva su estado mientras cambia de tamaño.
  await panel(page, 'p-mapa').getByTestId('pick').click();

  await dragSash(page, page.locator('.dock-sash-horizontal').first(), 60, 0);

  const after = await boxOf(panel(page, 'p-mapa'));
  expect(after.width).toBe(before.width - 60);
  await expect(size).toHaveText(`${after.width} × ${after.height}`);
  await expect(panel(page, 'p-mapa')).toContainText('Puntos elegidos: 1');
});

test('la prop `locked` bloquea los sashes', async ({ page }) => {
  const sash = page.locator('.dock-sash-horizontal').first();
  const free = await cellBox(page, 'notas');

  await page.getByTestId('lock').check();
  await expect(sash).toHaveClass(/dock-sash-disabled/);

  await page.getByTestId('lock').uncheck();
  await expect(sash).not.toHaveClass(/dock-sash-disabled/);
  await dragSash(page, sash, 60, 0);
  expect((await cellBox(page, 'notas')).width).toBe(free.width + 60);
});
