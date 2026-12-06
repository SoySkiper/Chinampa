import { expect } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

/**
 * Hueco de un grupo en el grid.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
export const cell = (page, id) => page.locator(`.dock-grid-cell[data-group-id="${id}"]`);

/** @param {Page} page */
export const cells = (page) => page.locator('.dock-grid-cell');

/**
 * Abre el playground y espera al primer layout del dock. Hasta que el
 * navegador le da su tamaño, los huecos están en el DOM pero sin colocar, y
 * medirlos en ese instante da cualquier cosa.
 *
 * @param {Page} page
 */
export async function openPlayground(page) {
  await page.goto('/');
  await expect(cell(page, 'lista')).toHaveAttribute('style', /width/);
}

/**
 * Envoltorio del contenido de un panel.
 *
 * @param {Page} page
 * @param {string} id Id del panel.
 */
export const panel = (page, id) => page.locator(`.dock-panel[data-panel-id="${id}"]`);

/**
 * @param {Page} page
 * @param {string} id Id del panel.
 */
export const tab = (page, id) => page.locator(`.dock-tab[data-panel-id="${id}"]`);

/**
 * Zona de contenido de un grupo: su hueco menos la cabecera y la separación.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
export const body = (page, id) => cell(page, id).locator('.dock-group-body');

/** @param {Locator} locator */
export async function boxOf(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`No está visible: ${locator}`);
  return box;
}

/**
 * Rectángulo del hueco de un grupo.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
export const cellBox = (page, id) => boxOf(cell(page, id));

/**
 * Arrastra con el ratón desde el centro de `sash` hasta desplazarlo `dx`, `dy`.
 *
 * @param {Page} page
 * @param {Locator} sash
 * @param {number} dx
 * @param {number} dy
 */
export async function dragSash(page, sash, dx, dy) {
  const box = await boxOf(sash);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

/**
 * Punto de un rectángulo, dado como fracción de su ancho y de su alto. Sin
 * fracciones, su centro.
 *
 * @param {{ x: number, y: number, width: number, height: number }} box
 * @param {number} [fx]
 * @param {number} [fy]
 */
export const pointIn = (box, fx = 0.5, fy = 0.5) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });

/**
 * Arrastra con el ratón desde el centro de `handle` hasta un punto de la
 * página y, salvo que se pida lo contrario, suelta.
 *
 * @param {Page} page
 * @param {Locator} handle
 * @param {{ x: number, y: number }} to
 * @param {{ drop?: boolean }} [options] Con `drop: false`, el botón sigue pulsado.
 */
export async function dragTo(page, handle, to, { drop = true } = {}) {
  const from = pointIn(await boxOf(handle));

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  if (drop) await page.mouse.up();
}

/** Sitio que el dock enseña mientras se arrastra. @param {Page} page */
export const dropOverlay = (page) => page.locator('.dock-drop-overlay');

/**
 * Títulos de las pestañas de un grupo, en orden.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
export const tabTitles = (page, id) => cell(page, id).locator('.dock-tab-title');

/**
 * El layout tal y como lo guarda el modelo.
 *
 * @param {Page} page
 * @returns {Promise<any>}
 */
export const savedLayout = (page) => page.evaluate('window.chinampa.model.toJSON()');

/**
 * Da el foco a un grupo pulsando en el centro de su contenido, lejos de los
 * bordes, donde están los sashes.
 *
 * @param {Page} page
 * @param {string} id Id del grupo.
 */
export async function focusGroup(page, id) {
  const box = await boxOf(body(page, id));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // Si el contenido es un iframe, el foco llega un instante después.
  await expect(page.locator('.dock-grid-cell-active')).toHaveAttribute('data-group-id', id);
}

/**
 * Comprueba que el contenido a la vista tapa, píxel a píxel, la zona de
 * contenido de cada grupo: ni se sale ni deja hueco.
 *
 * Espera a que se cumpla, porque el dock recoloca el contenido cuando el
 * navegador le avisa de un cambio de tamaño.
 *
 * @param {Page} page
 */
export async function expectPanelsAligned(page) {
  /** @param {string} selector */
  const rects = (selector) =>
    page.evaluate(
      (query) =>
        [...document.querySelectorAll(query)]
          .map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return `${x},${y} ${width}×${height}`;
          })
          .sort(),
      selector,
    );

  await expect(async () => {
    const bodies = await rects('.dock-group-body');
    expect(bodies.length).toBeGreaterThan(0);
    expect(await rects('.dock-panel:not(.dock-panel-hidden)')).toEqual(bodies);
  }).toPass({ timeout: 2000 });
}

/**
 * El documento del iframe de un panel de cámara, ya cargado.
 *
 * @param {Page} page
 * @param {string} id Id del panel.
 */
export async function cameraFrame(page, id) {
  const iframe = await panel(page, id).locator('iframe').elementHandle();
  const frame = await iframe?.contentFrame();
  if (!frame) throw new Error(`El panel "${id}" no tiene iframe`);
  // Espera al documento de `srcdoc`: antes de él hay un `about:blank` vacío.
  await frame.waitForSelector('#loaded');
  return frame;
}
