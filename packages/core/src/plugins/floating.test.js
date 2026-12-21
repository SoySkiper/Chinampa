import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDock } from '../index.js';
import { sketch } from '../model/testing.js';
import { floating } from './floating.js';

/** @typedef {import('../index.js').Dock} Dock */
/** @typedef {import('../index.js').DockOptions} DockOptions */
/** @typedef {import('../index.js').LayoutInput} LayoutInput */
/** @typedef {import('../index.js').PanelContext} PanelContext */
/** @typedef {import('../index.js').PluginContext} PluginContext */
/** @typedef {import('../index.js').WindowInput} WindowInput */
/** @typedef {import('./floating.js').FloatingOptions} FloatingOptions */

/** Docks creados en el test en curso. @type {Dock[]} */
const docks = [];

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  for (const dock of docks.splice(0)) dock.dispose();
  document.body.replaceChildren();
});

/**
 * Ventana con un grupo de un solo panel.
 *
 * @param {string} id
 * @param {string} groupId
 * @param {string} panelId
 * @param {[number, number, number, number]} bounds
 * @returns {WindowInput}
 */
const windowOf = (id, groupId, panelId, [x, y, width, height]) => ({
  id,
  x,
  y,
  width,
  height,
  root: { type: 'group', id: groupId, panels: [{ id: panelId, component: 'texto', title: panelId }] },
});

/**
 * `H[(mapa* lista) (camara*)]` y, flotando encima, la ventana `w1`, de
 * 400 × 300 en (100, 50), con el grupo `flota` y el panel `plano`. En
 * 800 × 600, `izq` mide 300 de ancho.
 *
 * @param {...WindowInput} more Más ventanas, encima de esa.
 * @returns {LayoutInput}
 */
const layoutWith = (...more) => ({
  version: 1,
  root: {
    type: 'branch',
    id: 'root',
    orientation: 'horizontal',
    children: [
      {
        type: 'group',
        id: 'izq',
        panels: [
          { id: 'mapa', component: 'texto', title: 'Mapa' },
          { id: 'lista', component: 'texto', title: 'Lista' },
        ],
      },
      { type: 'group', id: 'der', panels: [{ id: 'camara', component: 'texto', title: 'Cámara' }] },
    ],
    sizes: [300, 500],
  },
  windows: [windowOf('w1', 'flota', 'plano', [100, 50, 400, 300]), ...more],
});

/**
 * Dock de 800 × 600 con ese layout y el plugin instalado.
 *
 * @param {DockOptions & { floating?: FloatingOptions | null }} [options]
 *   `floating` son las opciones del plugin; con `null` no se instala.
 */
function setup({ floating: pluginOptions, ...options } = {}) {
  /** Id de panel → `layout` de su contenido. @type {Map<string, import('vitest').Mock>} */
  const layouts = new Map();
  const texto = (/** @type {PanelContext} */ { panel }) => {
    const layout = vi.fn();
    layouts.set(panel.id, layout);
    return { element: document.createElement('div'), layout };
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const dock = createDock(container, {
    layout: layoutWith(),
    components: { texto },
    plugins: pluginOptions === null ? [] : [floating(pluginOptions)],
    ...options,
  });
  docks.push(dock);
  dock.layout(800, 600);
  return { dock, container, layouts };
}

/**
 * @param {Dock} dock
 * @param {string} selector
 */
function find(dock, selector) {
  const element = dock.element.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`No hay ningún elemento "${selector}"`);
  return element;
}

/**
 * @param {Dock} dock
 * @param {string} [windowId]
 */
const frame = (dock, windowId = 'w1') => find(dock, `.dock-window[data-window-id="${windowId}"]`);

/**
 * Zona libre de la cabecera de un grupo: la fila de pestañas, fuera de ellas.
 *
 * @param {Dock} dock
 * @param {string} groupId
 */
const header = (dock, groupId) => find(dock, `.dock-grid-cell[data-group-id="${groupId}"] .dock-tabs`);

/**
 * @param {Dock} dock
 * @param {string} panelId
 */
const tab = (dock, panelId) => find(dock, `.dock-tab[data-panel-id="${panelId}"]`);

/**
 * @param {Dock} dock
 * @param {string} panelId
 */
const panel = (dock, panelId) => find(dock, `.dock-panel[data-panel-id="${panelId}"]`);

/**
 * Asa de una ventana.
 *
 * @param {Dock} dock
 * @param {string} name `n`, `s`, `e`, `w` o una esquina.
 * @param {string} [windowId]
 */
const grip = (dock, name, windowId = 'w1') => find(dock, `[data-window-id="${windowId}"] > .dock-window-resize-${name}`);

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

/** Lo que se enseña mientras se arrastra, o `null`. @param {Dock} dock */
function shown(dock) {
  const overlay = dock.element.querySelector('.dock-drop-overlay');
  return overlay instanceof HTMLElement && !overlay.hidden ? box(overlay) : null;
}

/**
 * @param {EventTarget} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
}

/**
 * Gesto sobre un elemento que captura el puntero: lo pulsa, lo mueve `dx` y
 * `dy` píxeles y, si no se pide otra cosa, lo suelta.
 *
 * @param {HTMLElement} target Donde se pulsa.
 * @param {number} dx
 * @param {number} dy
 * @param {{ capture?: HTMLElement, release?: boolean, init?: PointerEventInit }} [options]
 *   `capture` es el elemento que se queda con el puntero, si no es `target`.
 */
function pull(target, dx, dy, { capture = target, release = true, init = {} } = {}) {
  pointer(target, 'pointerdown', { clientX: 200, clientY: 100, ...init });
  pointer(capture, 'pointermove', { clientX: 200 + dx, clientY: 100 + dy, buttons: 1, ...init });
  if (release) pointer(capture, 'pointerup', { clientX: 200 + dx, clientY: 100 + dy, ...init });
}

/**
 * Arrastre de los del dock: pulsa en `handle` y lleva el puntero a un punto
 * del dock, sin soltarlo.
 *
 * jsdom no calcula posiciones: el dock queda en la esquina de la ventana, así
 * que las coordenadas de la ventana son las del dock.
 *
 * @param {HTMLElement} handle
 * @param {[number, number]} to
 * @param {PointerEventInit} [init]
 */
function dragTo(handle, [clientX, clientY], init = {}) {
  pointer(handle, 'pointerdown', { clientX: 0, clientY: 0, ...init });
  pointer(document.body, 'pointermove', { clientX, clientY, buttons: 1, ...init });
}

/**
 * @param {[number, number]} at
 * @param {PointerEventInit} [init]
 */
const drop = ([clientX, clientY], init = {}) => pointer(document.body, 'pointerup', { clientX, clientY, ...init });

describe('floating', () => {
  describe('mover una ventana', () => {
    it('arrastrar su cabecera la mueve, y su contenido va con ella', () => {
      const { dock } = setup();

      pull(header(dock, 'flota'), 50, 30, { capture: frame(dock), release: false });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([150, 80, 400, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ x: 150, y: 80, width: 400, height: 300 });
      // Es la ventana la que se mueve: el grupo no se arrastra.
      expect(dock.element.querySelector('.dock-drag-ghost')).toBeNull();
    });

    it('al soltar deja de seguir al puntero', () => {
      const { dock } = setup();
      pull(header(dock, 'flota'), 50, 30, { capture: frame(dock) });

      pointer(frame(dock), 'pointermove', { clientX: 700, clientY: 500, buttons: 1 });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
    });

    it('también termina si el puntero se cancela', () => {
      const { dock } = setup();
      pull(header(dock, 'flota'), 50, 30, { capture: frame(dock), release: false });

      pointer(frame(dock), 'pointercancel');
      pointer(frame(dock), 'pointermove', { clientX: 700, clientY: 500, buttons: 1 });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
    });

    it('no la saca del dock, ni en lo que se pinta ni en el layout', () => {
      const { dock } = setup();

      pull(header(dock, 'flota'), 2000, 2000, { capture: frame(dock), release: false });
      expect(box(frame(dock))).toEqual([400, 300, 400, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ x: 400, y: 300 });

      pointer(frame(dock), 'pointermove', { clientX: -2000, clientY: -2000, buttons: 1 });
      expect(box(frame(dock))).toEqual([0, 0, 400, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ x: 0, y: 0 });
    });

    it('pulsar la cabecera sin moverla solo le da el foco, y con él la sube', () => {
      const { dock } = setup({ layout: layoutWith(windowOf('w2', 'otra', 'notas', [300, 200, 300, 200])) });

      pull(header(dock, 'flota'), 0, 0, { capture: frame(dock) });

      expect(dock.windows.map((item) => item.id)).toEqual(['w2', 'w1']);
      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    });

    it('una pestaña no mueve la ventana: arrastra su panel', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'plano'), [650, 300]);
      expect(dock.element.querySelector('.dock-drag-ghost')).not.toBeNull();
      expect(box(frame(dock))).toEqual([100, 50, 400, 300]);

      drop([650, 300]);
      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara plano*)]');
    });

    it('el botón de cerrar de una pestaña tampoco la mueve', () => {
      const { dock } = setup();

      pull(find(dock, '.dock-window .dock-tab-close'), 50, 30, { capture: frame(dock), release: false });

      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50 });
    });

    it('solo se mueve con el botón principal', () => {
      const { dock } = setup();

      pull(header(dock, 'flota'), 50, 30, { capture: frame(dock), release: false, init: { button: 2 } });

      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50 });
    });

    it('con `dragAndDrop` en `false` no se mueve', () => {
      const { dock } = setup({ dragAndDrop: false });

      pull(header(dock, 'flota'), 50, 30, { capture: frame(dock), release: false });

      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50 });
    });

    it('la cabecera de un grupo del layout principal sigue arrastrando el grupo', () => {
      const { dock } = setup();

      dragTo(header(dock, 'izq'), [780, 300]);
      expect(dock.element.querySelector('.dock-drag-ghost')).not.toBeNull();

      drop([780, 300]);
      expect(sketch(dock.model.state)).toBe('H[(camara*) >(mapa* lista)] w1{(plano*)}');
    });

  });

  describe('barra de la ventana', () => {
    /** @param {Dock} dock */
    const bar = (dock) => find(dock, '[data-window-id="w1"] > .dock-window-bar');

    it('la ventana de un solo grupo con cabecera no la enseña: la mueve su cabecera', () => {
      const { dock } = setup();

      expect(bar(dock).hidden).toBe(true);
      expect(frame(dock).style.paddingTop).toBe('');
    });

    it('en una ventana con varios grupos la mueve la barra, que ocupa su sitio arriba', () => {
      const { dock } = setup();
      dock.movePanel('camara', { groupId: 'flota', position: 'bottom' });

      expect(bar(dock).hidden).toBe(false);
      expect(bar(dock).style.height).toBe('20px');
      expect(frame(dock).style.paddingTop).toBe('20px');
      // El contenido baja con sus grupos: 50 de la ventana y 20 de la barra.
      // jsdom no mide la cabecera.
      expect(box(panel(dock, 'plano'))[1]).toBe(70);

      pull(bar(dock), 50, 30, { capture: frame(dock) });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
      expect(sketch(dock.model.state)).toBe('(mapa* lista) w1{V[(plano*) >(camara*)]}');
    });

    it('con la barra, la cabecera de cada grupo arrastra ese grupo, y sin Mayús se acopla', () => {
      const { dock } = setup();
      dock.movePanel('camara', { groupId: 'flota', position: 'bottom' });
      const added = /** @type {string} */ (dock.activeGroup?.id);

      dragTo(header(dock, added), [10, 300]);
      drop([10, 300]);

      expect(box(frame(dock))).toEqual([100, 50, 400, 300]);
      expect(dock.windowOf(added)).toBeUndefined();
      expect(dock.findPanel('plano')?.group.id).toBe('flota');
    });

    it('cuando la ventana vuelve a ser un solo grupo con cabecera, la barra se va', () => {
      const { dock } = setup();
      dock.movePanel('camara', { groupId: 'flota', position: 'bottom' });

      dock.movePanel('camara', { groupId: 'flota' });

      expect(bar(dock).hidden).toBe(true);
      expect(frame(dock).style.paddingTop).toBe('0px');
      expect(box(panel(dock, 'camara'))[1]).toBe(50);
    });

    it('la ventana cuyo grupo no tiene cabecera se coge de la barra', () => {
      const { dock } = setup();
      dock.updateGroup('flota', { header: 'none' });

      expect(bar(dock).hidden).toBe(false);
      expect(box(panel(dock, 'plano'))).toEqual([100, 70, 400, 280]);

      pull(bar(dock), 50, 30, { capture: frame(dock) });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
    });

    it('pulsar la barra sube la ventana', () => {
      const { dock } = setup();
      dock.updateGroup('flota', { header: 'none' });
      dock.setActiveGroup('izq');

      pull(bar(dock), 0, 0, { capture: frame(dock) });

      expect(dock.activeGroup?.id).toBe('flota');
    });

    it('el alto de la barra cuenta en el mínimo de la ventana', () => {
      const { dock } = setup({ minimumGroupHeight: 100 });
      dock.updateGroup('flota', { header: 'none' });

      pull(grip(dock, 's'), 0, -500);

      expect(box(frame(dock))).toEqual([100, 50, 400, 120]);
    });

    it('con el grupo maximizado no hay barra', () => {
      const { dock } = setup();
      dock.updateGroup('flota', { header: 'none' });

      dock.maximizeGroup('flota');
      expect(bar(dock).hidden).toBe(true);
      expect(box(panel(dock, 'plano'))).toEqual([0, 0, 800, 600]);

      dock.restoreGroup();
      expect(bar(dock).hidden).toBe(false);
    });

    it('con `barHeight` en 0 no hay barra, y la cabecera de cualquier grupo mueve la ventana', () => {
      const { dock } = setup({ floating: { barHeight: 0 } });
      dock.movePanel('camara', { groupId: 'flota', position: 'bottom' });
      const added = /** @type {string} */ (dock.activeGroup?.id);

      expect(bar(dock).hidden).toBe(true);
      pull(header(dock, added), 50, 30, { capture: frame(dock) });

      expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
      expect(sketch(dock.model.state)).toBe('(mapa* lista) w1{V[(plano*) >(camara*)]}');
    });
  });

  describe('cambiar el tamaño de una ventana', () => {
    it('cada ventana tiene ocho asas, también las que se abren después', () => {
      const { dock } = setup();
      const names = () =>
        [...dock.element.querySelectorAll('.dock-window')].map((element) =>
          [...element.querySelectorAll(':scope > .dock-window-resize')].map((handle) =>
            handle.className.replace('dock-window-resize dock-window-resize-', ''),
          ),
        );

      expect(names()).toEqual([['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']]);

      dock.movePanel('lista', { position: 'window' });

      expect(names()).toHaveLength(2);
      expect(names()[1]).toHaveLength(8);
    });

    it.each([
      ['e', 50, 20, [100, 50, 450, 300]],
      ['w', -30, 20, [70, 50, 430, 300]],
      ['s', 50, 40, [100, 50, 400, 340]],
      ['n', 50, -20, [100, 30, 400, 320]],
      ['se', 50, 40, [100, 50, 450, 340]],
      ['nw', -30, -20, [70, 30, 430, 320]],
      ['ne', 50, -20, [100, 30, 450, 320]],
      ['sw', -30, 40, [70, 50, 430, 340]],
    ])('el asa `%s` tira de sus bordes y deja quietos los demás', (name, dx, dy, expected) => {
      const { dock } = setup();

      pull(grip(dock, name), dx, dy);

      expect(box(frame(dock))).toEqual(expected);
      const [x, y, width, height] = expected;
      expect(dock.findWindow('w1')).toMatchObject({ x, y, width, height });
    });

    it('el contenido de sus paneles sigue al marco', () => {
      const { dock, layouts } = setup();

      pull(grip(dock, 'nw'), -30, -20);

      expect(box(panel(dock, 'plano'))).toEqual([70, 30, 430, 320]);
      expect(layouts.get('plano')).toHaveBeenLastCalledWith(430, 320);
    });

    it.each([
      ['e', -1000, 0, [100, 50, 100, 300]],
      ['w', 1000, 0, [400, 50, 100, 300]],
      ['s', 0, -1000, [100, 50, 400, 80]],
      ['n', 0, 1000, [100, 270, 400, 80]],
    ])('con el asa `%s` no baja del mínimo de sus grupos', (name, dx, dy, expected) => {
      const { dock } = setup();

      pull(grip(dock, name), dx, dy);

      expect(box(frame(dock))).toEqual(expected);
      const [x, y, width, height] = expected;
      expect(dock.findWindow('w1')).toMatchObject({ x, y, width, height });
    });

    it.each([
      ['e', 1000, 0, [100, 50, 700, 300]],
      ['w', -1000, 0, [0, 50, 500, 300]],
      ['s', 0, 1000, [100, 50, 400, 550]],
      ['n', 0, -1000, [100, 0, 400, 350]],
    ])('con el asa `%s` no pasa del borde del dock', (name, dx, dy, expected) => {
      const { dock } = setup();

      pull(grip(dock, name), dx, dy);

      expect(box(frame(dock))).toEqual(expected);
      const [x, y, width, height] = expected;
      expect(dock.findWindow('w1')).toMatchObject({ x, y, width, height });
    });

    it.each([
      ['e', 1000, 0, [100, 50, 450, 300]],
      ['w', -1000, 0, [50, 50, 450, 300]],
      ['s', 0, 1000, [100, 50, 400, 320]],
      ['n', 0, -1000, [100, 30, 400, 320]],
    ])('con el asa `%s` no pasa del máximo de sus grupos', (name, dx, dy, expected) => {
      const { dock } = setup();
      dock.updateGroup('flota', { maximumWidth: 450, maximumHeight: 320 });

      pull(grip(dock, name), dx, dy);

      expect(box(frame(dock))).toEqual(expected);
      const [x, y, width, height] = expected;
      expect(dock.findWindow('w1')).toMatchObject({ x, y, width, height });
    });

    it('una ventana más grande que el máximo de sus grupos se pinta con ese máximo', () => {
      const { dock } = setup();

      dock.updateGroup('flota', { maximumWidth: 250 });

      expect(box(frame(dock))).toEqual([100, 50, 250, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ width: 400 });
    });

    it('todo lo que hace un gesto con una ventana lleva el mismo número de gesto', () => {
      const { dock } = setup();
      /** @type {(number | undefined)[]} */
      const gestures = [];
      dock.onDidLayoutChange((change) => {
        if (change.command.type === 'updateWindow') gestures.push(change.gesture);
      });
      const handle = grip(dock, 'e');

      pointer(handle, 'pointerdown', { clientX: 200, clientY: 100 });
      pointer(handle, 'pointermove', { clientX: 220, clientY: 100, buttons: 1 });
      pointer(handle, 'pointermove', { clientX: 240, clientY: 100, buttons: 1 });
      pointer(handle, 'pointerup', { clientX: 240, clientY: 100 });
      pull(grip(dock, 's'), 0, 20);

      expect(gestures).toHaveLength(3);
      expect(gestures[0]).toEqual(expect.any(Number));
      expect(gestures[1]).toBe(gestures[0]);
      expect(gestures[2]).not.toBe(gestures[0]);
    });

    it('al soltar el asa deja de seguir al puntero', () => {
      const { dock } = setup();
      pull(grip(dock, 'se'), 50, 40);

      pointer(grip(dock, 'se'), 'pointermove', { clientX: 700, clientY: 500, buttons: 1 });

      expect(box(frame(dock))).toEqual([100, 50, 450, 340]);
    });

    it('con `locked` no cambia de tamaño', () => {
      const { dock } = setup({ locked: true });

      pull(grip(dock, 'se'), 50, 40);
      expect(box(frame(dock))).toEqual([100, 50, 400, 300]);

      dock.locked = false;
      pull(grip(dock, 'se'), 50, 40);
      expect(box(frame(dock))).toEqual([100, 50, 450, 340]);
    });

    it('agarrar un asa sube la ventana', () => {
      const { dock } = setup({ layout: layoutWith(windowOf('w2', 'otra', 'notas', [300, 200, 300, 200])) });

      pull(grip(dock, 'n'), 0, 0);

      expect(dock.windows.map((item) => item.id)).toEqual(['w2', 'w1']);
      expect(dock.activeGroup?.id).toBe('flota');
    });

    it('si ya es la de arriba, agarrar un asa no cambia el grupo con el foco', () => {
      const { dock } = setup();
      dock.movePanel('camara', { groupId: 'flota', position: 'right' });
      const added = dock.activeGroup?.id;

      pull(grip(dock, 'n'), 0, -10);

      expect(dock.activeGroup?.id).toBe(added);
    });
  });

  describe('soltar con Mayús', () => {
    const shift = { shiftKey: true };

    it('una pestaña arrastrada con Mayús cae en una ventana nueva, bajo el puntero', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'lista'), [300, 250], shift);
      expect(shown(dock)).toEqual([240, 234, 400, 300]);
      expect(find(dock, '.dock-drop-overlay').classList.contains('dock-drop-overlay-free')).toBe(true);

      drop([300, 250], shift);
      expect(sketch(dock.model.state)).toMatch(/^H\[\(mapa\*\) \(camara\*\)\] w1\{\(plano\*\)\} w\d+\{>\(lista\*\)\}$/);
      expect(dock.windows.at(-1)).toMatchObject({ x: 240, y: 234, width: 400, height: 300 });
      expect(box(panel(dock, 'lista'))).toEqual([240, 234, 400, 300]);
    });

    it('la cabecera de un grupo, también, con todos sus paneles', () => {
      const { dock } = setup();

      dragTo(header(dock, 'izq'), [200, 100], shift);
      drop([200, 100], shift);

      expect(sketch(dock.model.state)).toMatch(/^\(camara\*\) w1\{\(plano\*\)\} w\d+\{>\(mapa\* lista\)\}$/);
      expect(dock.windows.at(-1)).toMatchObject({ x: 140, y: 84, width: 400, height: 300 });
    });

    it('sin Mayús, lo mismo se acopla como siempre', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'lista'), [650, 300]);
      expect(shown(dock)).toEqual([300, 0, 500, 600]);

      drop([650, 300]);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)] w1{(plano*)}');
    });

    it('pulsar o soltar Mayús a mitad del arrastre cambia entre flotar y acoplar', () => {
      const { dock } = setup();
      dragTo(tab(dock, 'lista'), [650, 300]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(shown(dock)).toEqual([400, 284, 400, 300]);

      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
      expect(shown(dock)).toEqual([300, 0, 500, 600]);
    });

    it('la ventana nueva mide lo que digan las opciones del plugin', () => {
      const { dock } = setup({ floating: { width: 240, height: 180 } });

      dragTo(tab(dock, 'lista'), [500, 250], shift);
      expect(shown(dock)).toEqual([440, 234, 240, 180]);

      drop([500, 250], shift);
      expect(dock.windows.at(-1)).toMatchObject({ x: 440, y: 234, width: 240, height: 180 });
    });

    it('la ventana nueva no se sale del dock', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'lista'), [790, 590], shift);
      expect(shown(dock)).toEqual([400, 300, 400, 300]);

      pointer(document.body, 'pointermove', { clientX: 10, clientY: 5, buttons: 1, ...shift });
      expect(shown(dock)).toEqual([0, 0, 400, 300]);

      drop([10, 5], shift);
      expect(dock.windows.at(-1)).toMatchObject({ x: 0, y: 0, width: 400, height: 300 });
    });

    it('la única pestaña de una ventana se la lleva consigo, con el tamaño que tiene', () => {
      const { dock } = setup();
      dock.updateWindow('w1', { width: 350, height: 250 });

      dragTo(tab(dock, 'plano'), [600, 400], shift);
      expect(shown(dock)).toEqual([450, 350, 350, 250]);

      drop([600, 400], shift);
      expect(dock.windows).toHaveLength(1);
      expect(dock.findWindow('w1')).toMatchObject({ x: 450, y: 350, width: 350, height: 250 });
    });

    it('`canDrop` también decide si se puede soltar en una ventana nueva', () => {
      const canDrop = vi.fn(({ command }) => command.target?.position !== 'window');
      const { dock } = setup({ canDrop });
      const before = dock.model.state.windows;

      dragTo(tab(dock, 'lista'), [500, 250], shift);
      expect(shown(dock)).toBeNull();
      pointer(document.body, 'pointermove', { clientX: 520, clientY: 260, buttons: 1, ...shift });
      expect(canDrop).toHaveBeenCalledTimes(1);

      drop([520, 260], shift);
      expect(dock.model.state.windows).toBe(before);
    });
  });

  describe('volver a acoplar', () => {
    const shift = { shiftKey: true };

    it('con Mayús, la cabecera de una ventana arrastra su grupo en lugar de moverla', () => {
      const { dock } = setup();

      dragTo(header(dock, 'flota'), [650, 300], shift);
      expect(box(frame(dock))).toEqual([100, 50, 400, 300]);
      expect(shown(dock)).toEqual([300, 0, 500, 600]);

      drop([650, 300], shift);
      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara plano*)]');
      expect(dock.windows).toEqual([]);
    });

    it('se puede soltar en lo que la propia ventana tapa', () => {
      const { dock } = setup();

      dragTo(header(dock, 'flota'), [150, 300], shift);
      expect(shown(dock)).toEqual([0, 0, 300, 600]);

      drop([150, 300], shift);
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista plano*) (camara*)]');
    });

    it('si se suelta Mayús a mitad del arrastre, la ventana se queda flotando bajo el puntero', () => {
      const { dock } = setup();
      dragTo(header(dock, 'flota'), [650, 300], shift);

      pointer(document.body, 'pointermove', { clientX: 300, clientY: 200, buttons: 1 });
      expect(shown(dock)).toEqual([240, 184, 400, 300]);

      drop([300, 200]);
      expect(dock.windows).toHaveLength(1);
      expect(dock.findWindow('w1')).toMatchObject({ x: 240, y: 184, width: 400, height: 300 });
    });
  });

  describe('instalación', () => {
    it('se instala igual con `use`', () => {
      const { dock } = setup({ floating: null });
      expect(dock.element.querySelector('.dock-window-resize')).toBeNull();

      expect(dock.use(floating())).toBe(dock);

      expect(dock.element.querySelectorAll('.dock-window-resize')).toHaveLength(8);
    });

    it('sin el plugin, la cabecera de una ventana arrastra su grupo y Mayús no hace nada', () => {
      const { dock } = setup({ floating: null });

      dragTo(header(dock, 'flota'), [650, 300]);
      expect(shown(dock)).toEqual([300, 0, 500, 600]);
      drop([650, 300]);
      expect(dock.windows).toEqual([]);

      dragTo(tab(dock, 'lista'), [650, 300], { shiftKey: true });
      expect(shown(dock)).toEqual([300, 0, 500, 600]);
    });

    it('al desmontar el dock no queda nada suyo', () => {
      const { dock, container } = setup();

      dock.dispose();

      expect(container.childElementCount).toBe(0);
    });
  });
});

describe('floating con un grupo maximizado', () => {
  it('la ventana que ocupa todo el dock no se mueve al arrastrar su cabecera', () => {
    const { dock } = setup();
    dock.maximizeGroup('flota');

    pull(header(dock, 'flota'), 50, 30, { capture: frame(dock) });

    expect(box(frame(dock))).toEqual([0, 0, 800, 600]);
    expect(dock.maximizedGroup?.id).toBe('flota');
    expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    // Tampoco se arrastra el grupo.
    expect(dock.element.querySelector('.dock-drag-ghost')).toBeNull();
  });

  it('al restaurarla, vuelve a moverse', () => {
    const { dock } = setup();
    dock.maximizeGroup('flota');
    dock.restoreGroup();

    pull(header(dock, 'flota'), 50, 30, { capture: frame(dock) });

    expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
  });

  it('con Mayús no tiene dónde acoplarse, porque lo demás no se ve: no cambia nada', () => {
    const { dock } = setup();
    dock.maximizeGroup('flota');
    const shift = { shiftKey: true };

    dragTo(header(dock, 'flota'), [650, 300], shift);
    expect(shown(dock)).toBeNull();

    drop([650, 300], shift);
    expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w1{>>(plano*)}');
  });

  it('con Mayús, el grupo maximizado del layout principal sale a una ventana, ya sin maximizar', () => {
    const { dock } = setup();
    dock.maximizeGroup('izq');
    const shift = { shiftKey: true };

    dragTo(header(dock, 'izq'), [650, 300], shift);
    expect(shown(dock)).toEqual([400, 284, 400, 300]);

    drop([650, 300], shift);
    expect(sketch(dock.model.state)).toBe('(camara*) w1{(plano*)} w2{>(mapa* lista)}');
    expect(dock.maximizedGroup).toBeUndefined();
    expect(box(frame(dock, 'w2'))).toEqual([400, 284, 400, 300]);
  });
});

describe('floating con una ventana que se pinta fuera del dock', () => {
  /**
   * El dock de siempre y, además, la ventana `w2`, popout, con el grupo
   * `fuera` y el panel `visor`. Otro plugin la pinta en una raíz de
   * 500 × 400 que, en jsdom, queda en la esquina de la página, por encima
   * del dock.
   */
  function setupHosted() {
    /** @type {PluginContext | undefined} */
    let received;
    const result = setup({
      layout: layoutWith({ ...windowOf('w2', 'fuera', 'visor', [900, 100, 500, 400]), popout: true }),
      plugins: [floating(), (context) => void (received = context)],
    });
    if (!received) throw new Error('El plugin no ha recibido su contexto');

    const host = document.body.appendChild(document.createElement('div'));
    const hosted = received.hostWindow('w2', host);
    hosted.layout(500, 400);

    /** @param {string} selector */
    const inside = (selector) => {
      const element = hosted.element.querySelector(selector);
      if (!(element instanceof HTMLElement)) throw new Error(`No hay ningún elemento "${selector}" en la ventana`);
      return element;
    };
    return { ...result, hosted, inside };
  }

  it('no le pone asas', () => {
    const { dock, hosted } = setupHosted();

    expect(hosted.element.querySelectorAll('.dock-window-resize')).toHaveLength(0);
    expect(dock.element.querySelectorAll('.dock-window-resize')).toHaveLength(8);
  });

  it('su cabecera no la mueve: arrastra el grupo, que se acopla donde se suelte', () => {
    const { dock, inside } = setupHosted();

    dragTo(inside('.dock-tabs'), [550, 300]);

    expect(shown(dock)).toEqual([300, 0, 500, 600]);
    expect(dock.findWindow('w2')).toMatchObject({ x: 900, y: 100 });

    drop([550, 300]);

    expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara visor*)] w1{(plano*)}');
  });

  it('con Mayús, lo que sale de ella flota sobre el dock con el tamaño que tenía', () => {
    const { dock, inside } = setupHosted();
    const shift = { shiftKey: true };

    dragTo(inside('.dock-tabs'), [650, 300], shift);
    // El sitio se enseña en el dock, donde va a flotar, y no en su raíz.
    expect(shown(dock)).toEqual([300, 200, 500, 400]);

    drop([650, 300], shift);

    expect(dock.findWindow('w2')).toMatchObject({ x: 300, y: 200, width: 500, height: 400 });
    expect(dock.findWindow('w2')?.popout).toBeUndefined();
  });

  it('sobre ella no flota nada: con Mayús, lo que se suelta también se acopla en lo que tiene', () => {
    const { dock } = setupHosted();
    const shift = { shiftKey: true };

    dragTo(tab(dock, 'lista'), [250, 200], shift);
    drop([250, 200], shift);

    expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1{(plano*)} w2^{>(visor lista*)}');
  });

  it('el grupo maximizado en ella no tapa el dock: las que flotan se siguen moviendo', () => {
    const { dock } = setupHosted();
    dock.maximizeGroup('fuera');

    pull(header(dock, 'flota'), 50, 30, { capture: frame(dock) });

    expect(box(frame(dock))).toEqual([150, 80, 400, 300]);
  });

  it('cuando deja de pintarse fuera, vuelve a ser una ventana flotante más', () => {
    const { dock, hosted } = setupHosted();

    hosted.dispose();

    expect(dock.element.querySelectorAll('[data-window-id="w2"] > .dock-window-resize')).toHaveLength(8);
    // Sin Mayús, su cabecera la mueve: no arrastra el grupo.
    pull(header(dock, 'fuera'), -50, -30, { capture: frame(dock, 'w2') });
    expect(dock.findWindow('w2')).toMatchObject({ x: 250, y: 70 });
    expect(dock.element.querySelector('.dock-drag-ghost')).toBeNull();
  });
});
