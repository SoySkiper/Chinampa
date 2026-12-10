import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { computeLayout } from '../grid/geometry.js';
import { LayoutModel } from '../model/layout-model.js';
import { findWindow, getWindowOf } from '../model/layout.js';
import { sketch } from '../model/testing.js';
import { DragController } from './drag-controller.js';

/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./drag-controller.js').DragGroupView} DragGroupView */
/** @typedef {import('./drag-controller.js').DragSource} DragSource */
/** @typedef {import('./drag-controller.js').DragSurface} DragSurface */

/** Dónde está el dock dentro de la ventana, en los tests. */
const ORIGIN = { x: 10, y: 20 };
const WIDTH = 800;
const HEIGHT = 600;
/** Alto de la cabecera de un grupo, en los tests. */
const HEADER = 30;

/** @type {DragController[]} */
const controllers = [];

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  // Cada controlador escucha al documento mientras hay una pulsación en curso.
  for (const controller of controllers.splice(0)) controller.dispose();
  vi.mocked(HTMLElement.prototype.setPointerCapture).mockReset();
  vi.mocked(HTMLElement.prototype.releasePointerCapture).mockReset();
  vi.mocked(HTMLElement.prototype.hasPointerCapture).mockReset().mockReturnValue(false);
  document.body.replaceChildren();
});

/**
 * `H[(a* b) (c*)]`. En 800 × 600, `izq` va de 0 a 300 y `der`, de 300 a 800.
 *
 * @returns {LayoutInput}
 */
const twoGroups = () => ({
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
          { id: 'a', title: 'Mapa' },
          { id: 'b', title: 'Lista' },
        ],
      },
      { type: 'group', id: 'der', panels: [{ id: 'c', title: 'Cámara' }] },
    ],
    sizes: [300, 500],
  },
});

/**
 * Rectángulo como los de `getBoundingClientRect`.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @returns {DOMRect}
 */
const domRect = (x, y, width, height) => ({
  x,
  y,
  width,
  height,
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
  toJSON: () => ({}),
});

/**
 * Pestaña de mentira, que va de `left` a `right` en coordenadas del dock.
 *
 * @param {string} panelId
 * @param {number} left
 * @param {number} right
 */
function fakeTab(panelId, left, right) {
  const element = document.createElement('div');
  element.dataset.panelId = panelId;
  element.getBoundingClientRect = () => domRect(left + ORIGIN.x, ORIGIN.y, right - left, HEADER);
  return element;
}

/**
 * Coordenadas de la ventana de un punto del dock.
 *
 * @param {number} x
 * @param {number} y
 */
const at = (x, y) => ({ clientX: x + ORIGIN.x, clientY: y + ORIGIN.y });

/**
 * @param {Object} [options]
 * @param {LayoutInput | null} [options.layout] `null` para un modelo vacío.
 * @param {Record<string, Partial<DragGroupView>>} [options.views] Vista de
 *   cada grupo. Los que faltan tienen cabecera, de 30 px y sin pestañas.
 * @param {Document} [options.ownerDocument]
 * @param {import('./drag-controller.js').DragHost['canDrop']} [options.canDrop]
 * @param {import('./drag-controller.js').DragHost['rectOf']} [options.rectOf]
 */
function setup({ layout = twoGroups(), views = {}, ownerDocument = document, canDrop, rectOf } = {}) {
  const model = layout ? new LayoutModel({ layout }) : new LayoutModel();
  const element = ownerDocument.createElement('div');
  ownerDocument.body.appendChild(element);
  element.getBoundingClientRect = () => domRect(ORIGIN.x, ORIGIN.y, WIDTH, HEIGHT);

  /** @param {LayoutState} state */
  const layoutOf = (state) => (state.root ? computeLayout(state.root, WIDTH, HEIGHT, () => ({})) : null);
  /** @returns {GridRender} */
  const paint = () => ({ state: model.state, layout: layoutOf(model.state), width: WIDTH, height: HEIGHT });
  /** @type {GridRender | null} */
  let render = paint();
  /** Raíces de las ventanas que se pintan fuera del dock. @type {DragSurface[]} */
  const surfaces = [];
  let windowRectOf = rectOf;

  const controller = new DragController({
    element,
    model,
    getRender: () => render,
    getSurfaces: () => surfaces,
    layoutOf,
    getGroupView: (groupId) => ({
      hasHeader: true,
      // Como en el dock: sin cabecera, el grupo intercambia.
      swaps: views[groupId]?.hasHeader === false,
      insets: { top: HEADER, right: 0, bottom: 0, left: 0 },
      tabs: [],
      ...views[groupId],
    }),
    canDrop,
    rectOf: (state, groupId, floating) => windowRectOf?.(state, groupId, floating),
  });
  controllers.push(controller);
  // Como el dock: cada cambio del modelo se pinta y el arrastre se entera.
  model.onDidChange(() => {
    render = paint();
    controller.refresh();
  });

  /**
   * @param {string} type
   * @param {PointerEventInit} init
   * @param {EventTarget} [target]
   */
  const pointer = (type, init, target = ownerDocument.body) => {
    const event = new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  /**
   * Pulsa en un punto del dock para arrastrar `source`.
   *
   * @param {DragSource} source
   * @param {number} x
   * @param {number} y
   * @param {PointerEventInit} [init]
   */
  const press = (source, x, y, init = {}) =>
    controller.start(new PointerEvent('pointerdown', { pointerId: 1, button: 0, ...at(x, y), ...init }), source);
  /**
   * @param {number} x
   * @param {number} y
   * @param {PointerEventInit} [init]
   */
  const move = (x, y, init = {}) => pointer('pointermove', { buttons: 1, ...at(x, y), ...init });
  /**
   * @param {number} x
   * @param {number} y
   */
  const release = (x, y) => pointer('pointerup', at(x, y));
  /**
   * Arrastra `source` desde la esquina del dock hasta un punto y lo suelta.
   *
   * @param {DragSource} source
   * @param {number} x
   * @param {number} y
   */
  const dragTo = (source, x, y) => {
    press(source, 40, 10);
    move(x, y);
    release(x, y);
  };

  const overlay = () => /** @type {HTMLElement | null} */ (element.querySelector('.dock-drop-overlay'));
  const ghost = () => /** @type {HTMLElement | null} */ (element.querySelector('.dock-drag-ghost'));
  /** `[left, top, width, height]` de lo que se enseña, o `null` si no se enseña nada. */
  const shown = () => {
    const found = overlay();
    if (!found || found.hidden) return null;
    return ['left', 'top', 'width', 'height'].map((property) => parseFloat(found.style.getPropertyValue(property)));
  };

  return {
    model,
    element,
    controller,
    pointer,
    press,
    move,
    release,
    dragTo,
    overlay,
    ghost,
    shown,
    setRender: (/** @type {GridRender | null} */ value) => {
      render = value;
    },
    surfaces,
    setRectOf: (/** @type {import('./drag-controller.js').DragHost['rectOf']} */ value) => {
      windowRectOf = value;
    },
  };
}

describe('DragController', () => {
  describe('start', () => {
    it('acepta un panel, un grupo o un panel nuevo', () => {
      expect(setup().press({ panelId: 'a' }, 40, 10)).toBe(true);
      expect(setup().press({ groupId: 'izq' }, 40, 10)).toBe(true);
      expect(setup().press({ panel: { title: 'Nuevo' } }, 40, 10)).toBe(true);
    });

    it('rechaza lo que no está en el layout', () => {
      const { press } = setup();

      expect(press({ panelId: 'no-existe' }, 40, 10)).toBe(false);
      expect(press({ groupId: 'no-existe' }, 40, 10)).toBe(false);
      expect(press(/** @type {any} */ ({}), 40, 10)).toBe(false);
      expect(press(/** @type {any} */ (null), 40, 10)).toBe(false);
    });

    it('solo empieza con el botón principal', () => {
      const { press } = setup();

      expect(press({ panelId: 'a' }, 40, 10, { button: 2 })).toBe(false);
      expect(press({ panelId: 'a' }, 40, 10, { button: 1 })).toBe(false);
    });

    it('no empieza otro mientras hay uno en curso', () => {
      const { press } = setup();
      press({ panelId: 'a' }, 40, 10);

      expect(press({ panelId: 'b' }, 140, 10)).toBe(false);
    });

    it('desactivado, no empieza', () => {
      const { controller, press } = setup();
      controller.enabled = false;

      expect(press({ panelId: 'a' }, 40, 10)).toBe(false);
    });

    it('después de dispose, no empieza', () => {
      const { controller, press } = setup();
      controller.dispose();

      expect(press({ panelId: 'a' }, 40, 10)).toBe(false);
    });
  });

  describe('de pulsación a arrastre', () => {
    it('mientras el puntero no se aleja, sigue siendo una pulsación', () => {
      const { controller, element, press, move, overlay } = setup();
      press({ panelId: 'a' }, 40, 10);

      move(42, 12);

      expect(controller.dragging).toBe(false);
      expect(element.setPointerCapture).not.toHaveBeenCalled();
      expect(element.classList.contains('dock-dragging')).toBe(false);
      expect(overlay()).toBeNull();
    });

    it('al alejarse unos píxeles empieza el arrastre y captura el puntero', () => {
      const { controller, element, press, move, overlay, ghost } = setup();
      press({ panelId: 'a' }, 40, 10, { pointerId: 7 });

      move(44, 10, { pointerId: 7 });

      expect(controller.dragging).toBe(true);
      expect(element.setPointerCapture).toHaveBeenCalledWith(7);
      expect(element.classList.contains('dock-dragging')).toBe(true);
      expect(overlay()?.parentElement).toBe(element);
      expect(ghost()?.parentElement).toBe(element);
    });

    it('soltar sin haber arrastrado no cambia nada', () => {
      const { controller, model, press, move, release, overlay } = setup();
      const before = model.state;
      press({ panelId: 'b' }, 40, 10);
      move(41, 10);

      release(41, 10);
      // La pulsación ha terminado: lo que el puntero haga después no cuenta.
      move(550, 300);

      expect(model.state).toBe(before);
      expect(controller.dragging).toBe(false);
      expect(overlay()).toBeNull();
    });

    it('si el botón se soltó sin que llegara el aviso, la pulsación se da por terminada', () => {
      const { controller, press, move } = setup();
      press({ panelId: 'a' }, 40, 10);

      move(200, 200, { buttons: 0 });

      expect(controller.dragging).toBe(false);
      // Ya se puede empezar otro.
      expect(press({ panelId: 'a' }, 40, 10)).toBe(true);
    });

    it('no hace caso a otros punteros', () => {
      const { controller, model, press, move, pointer } = setup();
      const before = model.state;
      press({ panelId: 'b' }, 40, 10);

      move(550, 300, { pointerId: 2 });
      expect(controller.dragging).toBe(false);

      move(550, 300);
      pointer('pointerup', { ...at(550, 300), pointerId: 2 });
      expect(controller.dragging).toBe(true);
      expect(model.state).toBe(before);
    });

    it('desde la pulsación, el navegador no empieza su propio arrastre', () => {
      const { press, release } = setup();
      const during = new Event('dragstart', { bubbles: true, cancelable: true });
      const after = new Event('dragstart', { bubbles: true, cancelable: true });

      press({ panelId: 'a' }, 40, 10);
      document.body.dispatchEvent(during);
      release(40, 10);
      document.body.dispatchEvent(after);

      expect(during.defaultPrevented).toBe(true);
      expect(after.defaultPrevented).toBe(false);
    });

    it('si no se puede capturar el puntero, no hay arrastre', () => {
      const { controller, element, press, move, overlay } = setup();
      vi.mocked(element.setPointerCapture).mockImplementation(() => {
        throw new DOMException('El puntero no está activo', 'NotFoundError');
      });
      press({ panelId: 'a' }, 40, 10);

      move(200, 200);

      expect(controller.dragging).toBe(false);
      expect(overlay()).toBeNull();
      expect(element.classList.contains('dock-dragging')).toBe(false);
    });
  });

  describe('etiqueta', () => {
    it('lleva el título del panel y sigue al puntero', () => {
      const { press, move, ghost } = setup();
      press({ panelId: 'b' }, 40, 10);

      move(200, 150);
      expect(ghost()?.textContent).toBe('Lista');
      expect(ghost()?.style.transform).toBe('translate(200px, 150px)');

      move(260, 190);
      expect(ghost()?.style.transform).toBe('translate(260px, 190px)');
    });

    it('de un grupo, lleva el panel a la vista y cuántos más hay', () => {
      const { press, move, ghost } = setup();
      press({ groupId: 'izq' }, 40, 10);
      move(200, 150);

      expect(ghost()?.textContent).toBe('Mapa +1');
    });

    it('de un grupo de un solo panel, solo su título', () => {
      const { press, move, ghost } = setup();
      press({ groupId: 'der' }, 40, 10);
      move(200, 150);

      expect(ghost()?.textContent).toBe('Cámara');
    });

    it('de un panel nuevo, su título', () => {
      const { press, move, ghost } = setup();
      press({ panel: { title: 'Nueva cámara' } }, 40, 10);
      move(200, 150);

      expect(ghost()?.textContent).toBe('Nueva cámara');
    });

    it('sin título, el id', () => {
      const { model, press, move, ghost } = setup();
      model.dispatch({ type: 'updatePanel', panelId: 'b', changes: { title: undefined } });
      press({ panelId: 'b' }, 40, 10);
      move(200, 150);

      expect(ghost()?.textContent).toBe('b');
    });
  });

  describe('soltar en un grupo', () => {
    it('en el centro, el panel entra en el grupo', () => {
      const { model, dragTo } = setup();

      dragTo({ panelId: 'b' }, 550, 300);

      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });

    it('en un lado, el panel abre un hueco nuevo a ese lado', () => {
      /** @type {[number, number, string][]} */
      const cases = [
        [320, 300, 'H[(a*) >(b*) (c*)]'],
        [780, 300, 'H[(a*) (c*) >(b*)]'],
        [550, 40, 'H[(a*) V[>(b*) (c*)]]'],
        [550, 560, 'H[(a*) V[(c*) >(b*)]]'],
      ];

      for (const [x, y, expected] of cases) {
        const { model, dragTo } = setup();
        dragTo({ panelId: 'b' }, x, y);
        expect(sketch(model.state)).toBe(expected);
      }
    });

    it('un panel puede partir su propio grupo', () => {
      const { model, dragTo } = setup();

      dragTo({ panelId: 'b' }, 150, 560);

      expect(sketch(model.state)).toBe('H[V[(a*) >(b*)] (c*)]');
    });

    it('soltar un panel en el centro de su propio grupo lo deja donde estaba', () => {
      const { model, dragTo } = setup();

      dragTo({ panelId: 'a' }, 150, 300);

      expect(sketch(model.state)).toBe('H[>(a* b) (c*)]');
    });

    it('un grupo entero se mueve con todos sus paneles', () => {
      const { model, dragTo } = setup();

      dragTo({ groupId: 'izq' }, 780, 300);

      expect(sketch(model.state)).toBe('H[(c*) >(a* b)]');
    });

    it('un grupo soltado en el centro de otro le pasa sus paneles', () => {
      const { model, dragTo } = setup();

      dragTo({ groupId: 'izq' }, 550, 300);

      expect(sketch(model.state)).toBe('>(c a* b)');
    });

    it('un panel nuevo se añade al soltarlo', () => {
      const { model, dragTo } = setup();

      dragTo({ panel: { id: 'n', title: 'Nuevo' } }, 550, 560);

      expect(sketch(model.state)).toBe('H[(a* b) V[(c*) >(n*)]]');
    });

    it('el cambio es un solo comando', () => {
      const { model, dragTo } = setup();
      const changes = vi.fn();
      model.onDidChange(changes);

      dragTo({ panelId: 'b' }, 320, 300);

      expect(changes).toHaveBeenCalledTimes(1);
      expect(changes.mock.calls[0][0].command).toEqual({
        type: 'movePanel',
        panelId: 'b',
        target: { groupId: 'der', position: 'left' },
      });
    });

    it('la posición con la que se suelta es la del `pointerup`', () => {
      const { model, press, move, release } = setup();
      press({ panelId: 'b' }, 40, 10);
      move(320, 300);

      release(780, 300);

      expect(sketch(model.state)).toBe('H[(a*) (c*) >(b*)]');
    });
  });

  describe('grupo sin cabecera', () => {
    const views = { der: { hasHeader: false, insets: { top: 0, right: 0, bottom: 0, left: 0 } } };

    it('en su centro, un panel se intercambia con el que tiene', () => {
      const { model, dragTo } = setup({ views });
      const changes = vi.fn();
      model.onDidChange(changes);

      dragTo({ panelId: 'b' }, 550, 300);

      expect(sketch(model.state)).toBe('H[(a* c) >(b*)]');
      expect(changes).toHaveBeenCalledTimes(1);
      expect(changes.mock.calls[0][0].command).toEqual({ type: 'swapPanels', panelId: 'b', withPanelId: 'c' });
    });

    it('en su centro, un grupo se intercambia con él y cada uno ocupa el hueco del otro', () => {
      const { model, dragTo } = setup({ views });
      const changes = vi.fn();
      model.onDidChange(changes);

      dragTo({ groupId: 'izq' }, 550, 300);

      expect(sketch(model.state)).toBe('H[(c*) >(a* b)]');
      expect(changes.mock.calls[0][0].command).toEqual({ type: 'swapGroups', groupId: 'izq', withGroupId: 'der' });
    });

    it('al intercambiar enseña el hueco entero del grupo', () => {
      for (const source of [{ panelId: 'b' }, { groupId: 'izq' }]) {
        const { press, move, shown } = setup({ views });
        press(source, 40, 10);

        move(550, 300);

        expect(shown()).toEqual([300, 0, 500, 600]);
      }
    });

    it('un panel nuevo no tiene con qué intercambiarse: gana el lado más cercano', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panel: { id: 'n' } }, 560, 300);

      expect(sketch(model.state)).toBe('H[(a* b) (c*) >(n*)]');
    });

    it('soltar un panel en el centro de su propio grupo lo deja donde estaba', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panelId: 'c' }, 550, 300);

      expect(sketch(model.state)).toBe('H[(a* b) >(c*)]');
    });

    it('a sus lados sigue abriendo un hueco nuevo', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panelId: 'b' }, 780, 300);

      expect(sketch(model.state)).toBe('H[(a*) (c*) >(b*)]');
    });

    it('su borde superior también es una zona: no hay cabecera que lo ocupe', () => {
      const { model, press, move, release } = setup({ views });
      press({ panelId: 'b' }, 40, 10);

      // Lejos del borde del dock, que tiene su propia zona.
      move(550, 100);
      release(550, 100);

      expect(sketch(model.state)).toBe('H[(a*) V[>(b*) (c*)]]');
    });
  });

  describe('soltar en una cabecera', () => {
    const tabs = () => ({
      izq: { tabs: [fakeTab('a', 0, 100), fakeTab('b', 100, 200)] },
      der: { tabs: [fakeTab('c', 300, 400)] },
    });

    it('antes de la mitad de una pestaña, el panel cae delante de ella', () => {
      const { model, dragTo } = setup({ views: tabs() });

      dragTo({ panelId: 'b' }, 320, 15);

      expect(sketch(model.state)).toBe('H[(a*) >(b* c)]');
    });

    it('pasada la mitad, cae detrás', () => {
      const { model, dragTo } = setup({ views: tabs() });

      dragTo({ panelId: 'b' }, 380, 15);

      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });

    it('en el hueco libre de la cabecera, cae al final', () => {
      const { model, dragTo } = setup({ views: tabs() });

      dragTo({ panelId: 'b' }, 700, 15);

      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });

    it('reordena las pestañas de su propio grupo', () => {
      const forward = setup({ views: tabs() });
      forward.dragTo({ panelId: 'a' }, 180, 15);
      expect(sketch(forward.model.state)).toBe('H[>(b a*) (c*)]');

      const backward = setup({ views: tabs() });
      backward.dragTo({ panelId: 'b' }, 20, 15);
      expect(sketch(backward.model.state)).toBe('H[>(b* a) (c*)]');
    });

    it('soltar una pestaña junto a sí misma no la mueve', () => {
      for (const x of [20, 120]) {
        const { model, dragTo } = setup({ views: tabs() });
        const { root } = model.state;

        dragTo({ panelId: 'a' }, x, 15);

        expect(model.state.root).toBe(root);
      }
    });

    it('un grupo entero cae entre las pestañas de otro', () => {
      const { model, dragTo } = setup({ views: tabs() });

      dragTo({ groupId: 'izq' }, 320, 15);

      expect(sketch(model.state)).toBe('>(a* b c)');
    });

    it('enseña una marca en el hueco entre pestañas', () => {
      const { press, move, overlay, shown } = setup({ views: tabs() });
      press({ panelId: 'b' }, 140, 10);

      move(320, 15);
      expect(shown()).toEqual([299, 0, 2, HEADER]);
      expect(overlay()?.classList.contains('dock-drop-overlay-insert')).toBe(true);

      move(380, 15);
      expect(shown()).toEqual([399, 0, 2, HEADER]);
    });

    it('en una cabecera sin pestañas, el panel entra al final y se enseña el grupo', () => {
      const { model, press, move, release, overlay, shown } = setup();
      press({ panelId: 'b' }, 40, 10);

      move(550, 15);
      expect(shown()).toEqual([300, 0, 500, 600]);
      expect(overlay()?.classList.contains('dock-drop-overlay-insert')).toBe(false);

      release(550, 15);
      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });

    it('si las pestañas no siguen el orden del grupo, manda la pestaña vecina', () => {
      // La cabecera enseña `b` antes que `a`.
      const views = { izq: { tabs: [fakeTab('b', 0, 100), fakeTab('a', 100, 200)] } };
      const { model, dragTo } = setup({ views });

      // Delante de la pestaña de `a`, que es el primer panel del grupo.
      dragTo({ panelId: 'c' }, 60, 15);

      expect(sketch(model.state)).toBe('>(c* a b)');
    });
  });

  describe('cabecera que intercambia', () => {
    // Una cabecera propia que no deja elegir entre varios paneles.
    const views = { der: { swaps: true } };

    it('sobre ella o en el centro del grupo, un panel se intercambia con el que hay', () => {
      for (const [x, y] of [
        [550, 15],
        [550, 300],
      ]) {
        const { model, dragTo } = setup({ views });

        dragTo({ panelId: 'b' }, x, y);

        expect(sketch(model.state)).toBe('H[(a* c) >(b*)]');
      }
    });

    it('un grupo soltado sobre ella se intercambia con el suyo', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ groupId: 'izq' }, 550, 15);

      expect(sketch(model.state)).toBe('H[(c*) >(a* b)]');
    });

    it('sobre ella enseña el hueco entero del grupo, no una marca entre pestañas', () => {
      const { press, move, shown, overlay } = setup({ views });
      press({ panelId: 'b' }, 40, 10);

      move(550, 15);

      expect(shown()).toEqual([300, 0, 500, 600]);
      expect(overlay()?.classList.contains('dock-drop-overlay-insert')).toBe(false);
    });

    it('un panel nuevo sobre ella no tiene con qué intercambiarse: gana el lado más cercano del grupo', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panel: { id: 'n' } }, 550, 15);

      expect(sketch(model.state)).toBe('H[(a* b) V[>(n*) (c*)]]');
    });

    it('a los lados del grupo sigue abriendo un hueco nuevo', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panelId: 'b' }, 780, 300);

      expect(sketch(model.state)).toBe('H[(a*) (c*) >(b*)]');
    });

    it('la cabecera del propio grupo deja su panel donde estaba', () => {
      const { model, dragTo } = setup({ views });

      dragTo({ panelId: 'c' }, 550, 15);

      expect(sketch(model.state)).toBe('H[(a* b) >(c*)]');
    });
  });

  describe('`canDrop`', () => {
    it('recibe lo que se arrastra y el comando que se despacharía', () => {
      const canDrop = vi.fn(() => true);
      const { model, press, move, release } = setup({ canDrop });
      const source = { panelId: 'b' };
      press(source, 40, 10);

      move(550, 300);

      expect(canDrop).toHaveBeenCalledTimes(1);
      expect(canDrop).toHaveBeenCalledWith({
        source,
        command: { type: 'movePanel', panelId: 'b', target: { groupId: 'der', position: 'center' } },
      });

      release(550, 300);
      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });

    it('con `false`, ese destino ni se enseña ni admite soltar', () => {
      const { model, press, move, release, shown } = setup({
        canDrop: ({ command }) => command.type !== 'movePanel' || command.target?.position !== 'center',
      });
      const before = model.state;
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(shown()).toBeNull();

      move(780, 300);
      expect(shown()).toEqual([550, 0, 250, 600]);

      move(550, 300);
      expect(shown()).toBeNull();

      release(550, 300);
      expect(model.state).toBe(before);
    });

    it('se consulta cuando cambia el destino, no con cada movimiento', () => {
      const canDrop = vi.fn(() => false);
      const { press, move } = setup({ canDrop });
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      move(555, 305);
      move(560, 310);
      expect(canDrop).toHaveBeenCalledTimes(1);

      move(780, 300);
      expect(canDrop).toHaveBeenCalledTimes(2);
    });

    it('se vuelve a consultar si el dock se pinta a mitad del arrastre', () => {
      const canDrop = vi.fn(() => false);
      const { model, press, move } = setup({ canDrop });
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);

      model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });

      expect(canDrop).toHaveBeenCalledTimes(2);
    });

    it('no se consulta para un destino que el layout no admite', () => {
      const canDrop = vi.fn(() => true);
      const { press, move } = setup({ canDrop });
      press({ panel: { id: 'a' } }, 40, 10);

      move(550, 300);

      expect(canDrop).not.toHaveBeenCalled();
    });

    it('permite un mosaico fijo: intercambiar sí, partir no', () => {
      const headless = { hasHeader: false, insets: { top: 0, right: 0, bottom: 0, left: 0 } };
      const { model, dragTo } = setup({
        views: { izq: headless, der: headless },
        canDrop: ({ command }) => command.type === 'swapPanels' || command.type === 'swapGroups',
      });
      const before = model.state;

      dragTo({ panelId: 'c' }, 40, 300);
      expect(model.state).toBe(before);

      dragTo({ panelId: 'c' }, 150, 300);
      expect(sketch(model.state)).toBe('H[>(c* b) (a*)]');
    });
  });

  describe('destinos propuestos', () => {
    /** Propone siempre el lado de abajo de `der`. */
    const below = () => ({ key: 'abajo', target: { groupId: 'der', position: /** @type {const} */ ('bottom') } });

    /**
     * Propone una ventana nueva de 200 × 100 con la esquina en el puntero.
     *
     * @param {import('./drag-controller.js').DropQuery} query
     */
    const float = ({ x, y }) => ({
      key: 'flotar',
      target: { position: /** @type {const} */ ('window'), bounds: { x, y, width: 200, height: 100 } },
    });

    /**
     * Como el dock: el hueco de un grupo que está en una ventana es el de la ventana.
     *
     * @param {LayoutState} state
     * @param {string} groupId
     */
    const windowRect = (state, groupId) => {
      const owner = getWindowOf(state, groupId);
      return owner && { x: owner.x, y: owner.y, width: owner.width, height: owner.height };
    };

    it('lo que propone un resolver vale antes que lo que hay bajo el puntero', () => {
      const { model, controller, press, move, release, shown, overlay } = setup();
      controller.addResolver(below);
      press({ panelId: 'b' }, 40, 10);

      move(100, 300);
      expect(shown()).toEqual([300, 300, 500, 300]);
      expect(overlay()?.classList.contains('dock-drop-overlay-free')).toBe(true);

      release(100, 300);
      expect(sketch(model.state)).toBe('H[(a*) V[(c*) >(b*)]]');
    });

    it('si no propone nada, decide el dock como siempre', () => {
      const { controller, press, move, shown, overlay } = setup();
      let propose = true;
      controller.addResolver(() => (propose ? below() : undefined));
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);

      propose = false;
      move(551, 300);

      expect(shown()).toEqual([300, 0, 500, 600]);
      expect(overlay()?.classList.contains('dock-drop-overlay-free')).toBe(false);
    });

    it('recibe lo que se arrastra, el estado, el puntero en coordenadas del dock y si Mayús está pulsada', () => {
      const { model, controller, press, move } = setup();
      const resolver = vi.fn();
      controller.addResolver(resolver);
      const source = { panelId: 'b' };
      press(source, 40, 10);

      move(550, 300, { shiftKey: true, screenX: 1560, screenY: 420 });
      expect(resolver).toHaveBeenLastCalledWith({
        source,
        state: model.state,
        x: 550,
        y: 300,
        screenX: 1560,
        screenY: 420,
        shiftKey: true,
      });
      expect(resolver.mock.lastCall?.[0]).not.toHaveProperty('windowId');

      move(560, 310);
      expect(resolver).toHaveBeenLastCalledWith({
        source,
        state: model.state,
        x: 560,
        y: 310,
        screenX: 0,
        screenY: 0,
        shiftKey: false,
      });
    });

    it('se les pregunta en orden y vale el primero que propone', () => {
      const { controller, press, move, shown } = setup();
      const first = vi.fn();
      const second = vi.fn(below);
      const third = vi.fn();
      for (const resolver of [first, second, third]) controller.addResolver(resolver);
      press({ panelId: 'b' }, 40, 10);

      move(100, 300);

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
      expect(third).not.toHaveBeenCalled();
      expect(shown()).toEqual([300, 300, 500, 300]);
    });

    it('fuera del dock no se les pregunta', () => {
      const { controller, press, move, shown } = setup();
      const resolver = vi.fn(below);
      controller.addResolver(resolver);
      press({ panelId: 'b' }, 40, 10);

      move(WIDTH + 50, 300);

      expect(resolver).not.toHaveBeenCalled();
      expect(shown()).toBeNull();
    });

    it('un resolver retirado deja de consultarse', () => {
      const { controller, press, move, shown } = setup();
      const resolver = vi.fn(below);
      controller.addResolver(resolver).dispose();
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);

      expect(resolver).not.toHaveBeenCalled();
      expect(shown()).toEqual([300, 0, 500, 600]);
    });

    it('mientras la clave no cambia no se vuelve a consultar `canDrop`, pero el sitio sigue al puntero', () => {
      const canDrop = vi.fn(() => true);
      const { model, controller, press, move, release, shown } = setup({ canDrop, rectOf: windowRect });
      controller.addResolver(float);
      press({ panelId: 'b' }, 40, 10);

      move(100, 50);
      expect(shown()).toEqual([100, 50, 200, 100]);

      move(300, 250);
      expect(shown()).toEqual([300, 250, 200, 100]);
      expect(canDrop).toHaveBeenCalledTimes(1);

      release(310, 260);
      expect(model.state.windows).toMatchObject([{ x: 310, y: 260, width: 200, height: 100 }]);
      expect(sketch(model.state)).toMatch(/^H\[\(a\*\) \(c\*\)\] w\d+\{>\(b\*\)\}$/);
    });

    it('si `canDrop` dice que no, esa clave no admite soltar mientras no cambie', () => {
      const canDrop = vi.fn(() => false);
      const { model, controller, press, move, release, shown } = setup({ canDrop, rectOf: windowRect });
      const before = model.state;
      controller.addResolver(float);
      press({ panelId: 'b' }, 40, 10);

      move(100, 50);
      move(300, 250);
      expect(shown()).toBeNull();
      expect(canDrop).toHaveBeenCalledTimes(1);

      release(300, 250);
      expect(model.state).toBe(before);
    });

    it('al cambiar de clave se vuelve a consultar', () => {
      const canDrop = vi.fn(() => true);
      const { controller, press, move } = setup({ canDrop, rectOf: windowRect });
      controller.addResolver((query) => (query.x < 400 ? float(query) : below()));
      press({ panelId: 'b' }, 40, 10);

      move(100, 50);
      move(500, 50);
      move(120, 50);

      expect(canDrop).toHaveBeenCalledTimes(3);
    });

    it('pulsar o soltar Mayús a mitad del arrastre cambia el destino sin mover el puntero', () => {
      const { controller, press, move, shown } = setup();
      controller.addResolver(({ shiftKey }) => (shiftKey ? below() : undefined));
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);
      expect(shown()).toEqual([300, 0, 500, 600]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(shown()).toEqual([300, 300, 500, 300]);

      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
      expect(shown()).toEqual([300, 0, 500, 600]);
    });

    it('un destino propuesto que el layout no admite no se enseña ni se suelta', () => {
      const { model, controller, press, move, release, shown } = setup();
      const before = model.state;
      controller.addResolver(() => ({ key: 'malo', target: { groupId: 'no-existe' } }));
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(shown()).toBeNull();

      release(550, 300);
      expect(model.state).toBe(before);
    });
  });

  describe('soltar en un borde del dock', () => {
    it('el panel ocupa ese borde del layout entero', () => {
      /** @type {[number, number, string][]} */
      const cases = [
        [5, 300, 'H[>(b*) (a*) (c*)]'],
        [795, 300, 'H[(a*) (c*) >(b*)]'],
        [550, 595, 'V[H[(a*) (c*)] >(b*)]'],
      ];

      for (const [x, y, expected] of cases) {
        const { model, dragTo } = setup();
        dragTo({ panelId: 'b' }, x, y);
        expect(sketch(model.state)).toBe(expected);
      }
    });

    it('el borde superior solo cuenta donde no hay cabecera', () => {
      const withHeader = setup();
      withHeader.dragTo({ panelId: 'b' }, 550, 5);
      expect(sketch(withHeader.model.state)).toBe('H[(a*) >(c b*)]');

      const without = setup({
        views: { der: { hasHeader: false, insets: { top: 0, right: 0, bottom: 0, left: 0 } } },
      });
      without.dragTo({ panelId: 'b' }, 550, 5);
      expect(sketch(without.model.state)).toBe('V[>(b*) H[(a*) (c*)]]');
    });
  });

  describe('lo que se enseña', () => {
    it('es el hueco que ocuparía lo que se arrastra', () => {
      const { press, move, shown, overlay } = setup();
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(shown()).toEqual([300, 0, 500, 600]);
      expect(overlay()?.classList.contains('dock-drop-overlay-insert')).toBe(false);

      move(320, 300);
      expect(shown()).toEqual([300, 0, 250, 600]);

      move(550, 560);
      expect(shown()).toEqual([300, 300, 500, 300]);
    });

    it('tiene en cuenta el hueco que deja libre lo que se arrastra', () => {
      const { press, move, shown } = setup();
      press({ groupId: 'izq' }, 40, 10);

      // Al irse `izq`, `der` ocupa todo el dock; `izq` cae en su mitad inferior.
      move(550, 560);

      expect(shown()).toEqual([0, 300, 800, 300]);
    });

    it('si soltar no cambia nada, enseña el sitio donde ya está', () => {
      const { press, move, shown } = setup();
      press({ groupId: 'izq' }, 40, 10);

      move(150, 300);

      expect(shown()).toEqual([0, 0, 300, 600]);
    });

    it('fuera del dock no enseña nada, y soltar ahí no cambia nada', () => {
      const { model, press, move, release, shown } = setup();
      const before = model.state;
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);
      expect(shown()).not.toBeNull();

      for (const [x, y] of [
        [-5, 300],
        [WIDTH, 300],
        [550, -5],
        [550, HEIGHT],
      ]) {
        move(x, y);
        expect(shown()).toBeNull();
      }

      release(-5, 300);
      expect(model.state).toBe(before);
    });

    it('vuelve a enseñarse al entrar otra vez en el dock', () => {
      const { press, move, shown } = setup();
      press({ panelId: 'b' }, 40, 10);
      move(-5, 300);

      move(550, 300);

      expect(shown()).toEqual([300, 0, 500, 600]);
    });

    it('cuenta las coordenadas desde dentro del borde del dock', () => {
      const { element, press, move, ghost } = setup();
      Object.defineProperties(element, { clientLeft: { value: 3 }, clientTop: { value: 5 } });
      press({ panelId: 'b' }, 40, 10);

      move(200, 150);

      expect(ghost()?.style.transform).toBe('translate(197px, 145px)');
    });

    it('un panel nuevo cuyo id ya existe no se puede soltar', () => {
      const { model, press, move, release, shown } = setup();
      const before = model.state;
      press({ panel: { id: 'a' } }, 40, 10);

      move(550, 300);
      expect(shown()).toBeNull();

      release(550, 300);
      expect(model.state).toBe(before);
    });
  });

  describe('layout vacío', () => {
    it('un panel nuevo cae en cualquier punto y ocupa todo el dock', () => {
      const { model, press, move, release, shown } = setup({ layout: null });
      press({ panel: { id: 'n' } }, 40, 10);

      move(400, 300);
      expect(shown()).toEqual([0, 0, WIDTH, HEIGHT]);

      release(400, 300);
      expect(sketch(model.state)).toBe('>(n*)');
    });

    it('mientras el dock no tiene tamaño, no se puede soltar', () => {
      const { model, press, move, release, shown, setRender } = setup();
      const before = model.state;
      setRender({ state: model.state, layout: null, width: 0, height: 0 });
      press({ panelId: 'b' }, 40, 10);

      move(400, 300);
      expect(shown()).toBeNull();

      release(400, 300);
      expect(model.state).toBe(before);
    });

    it('antes del primer pintado tampoco', () => {
      const { press, move, shown, setRender } = setup();
      setRender(null);
      press({ panelId: 'b' }, 40, 10);

      move(400, 300);

      expect(shown()).toBeNull();
    });
  });

  describe('cancelar', () => {
    /** @param {ReturnType<typeof setup>} context */
    const expectCancelled = ({ controller, model, element, overlay, ghost, release }) => {
      const before = model.state;
      expect(controller.dragging).toBe(false);
      expect(overlay()).toBeNull();
      expect(ghost()).toBeNull();
      expect(element.classList.contains('dock-dragging')).toBe(false);

      // Soltar después ya no hace nada.
      release(550, 300);
      expect(model.state).toBe(before);
    };

    /** Arrastre de `b` ya en curso, sobre el centro de `der`. */
    const dragging = () => {
      const context = setup();
      context.press({ panelId: 'b' }, 40, 10);
      context.move(550, 300);
      return context;
    };

    it('Escape cancela el arrastre y no llega a nadie más', () => {
      const context = dragging();
      const outside = vi.fn();
      document.body.addEventListener('keydown', outside);

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);

      expectCancelled(context);
      expect(event.defaultPrevented).toBe(true);
      expect(outside).not.toHaveBeenCalled();
      document.body.removeEventListener('keydown', outside);
    });

    it('las demás teclas no cancelan, y Escape sin arrastre pasa de largo', () => {
      const context = dragging();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      expect(context.controller.dragging).toBe(true);
      context.controller.cancel();

      const pressed = setup();
      pressed.press({ panelId: 'b' }, 40, 10);
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    it('`pointercancel` lo cancela', () => {
      const context = dragging();

      context.pointer('pointercancel', {});

      expectCancelled(context);
    });

    it('perder la captura del puntero lo cancela', () => {
      const context = dragging();

      context.pointer('lostpointercapture', {}, context.element);

      expectCancelled(context);
    });

    it('que la pierda otro elemento del dock no lo cancela', () => {
      const context = dragging();
      const child = context.element.appendChild(document.createElement('div'));

      context.pointer('lostpointercapture', {}, child);

      expect(context.controller.dragging).toBe(true);
    });

    it('`cancel` lo cancela', () => {
      const context = dragging();

      context.controller.cancel();

      expectCancelled(context);
    });

    it('desactivar el arrastre lo cancela', () => {
      const context = dragging();

      context.controller.enabled = false;

      expectCancelled(context);
    });

    it('`dispose` lo cancela', () => {
      const context = dragging();

      context.controller.dispose();

      expectCancelled(context);
    });

    it('si el botón deja de estar pulsado sin `pointerup`, se cancela', () => {
      const context = dragging();

      context.move(560, 300, { buttons: 0 });

      expectCancelled(context);
    });

    it('al terminar suelta el puntero, si aún lo tiene', () => {
      const context = dragging();
      vi.mocked(context.element.hasPointerCapture).mockReturnValue(true);

      context.controller.cancel();

      expect(context.element.releasePointerCapture).toHaveBeenCalledWith(1);
    });

    it('al soltar también se recoge todo', () => {
      const { controller, element, press, move, release, overlay, ghost } = setup();
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);

      release(550, 300);

      expect(controller.dragging).toBe(false);
      expect(overlay()).toBeNull();
      expect(ghost()).toBeNull();
      expect(element.classList.contains('dock-dragging')).toBe(false);
    });
  });

  describe('cambios del layout a mitad del arrastre', () => {
    it('si lo que se arrastra desaparece, el arrastre se cancela', () => {
      const { controller, model, press, move, overlay } = setup();
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);

      model.dispatch({ type: 'removePanel', panelId: 'b' });

      expect(controller.dragging).toBe(false);
      expect(overlay()).toBeNull();
    });

    it('si desaparece antes de empezar a arrastrar, la pulsación se olvida', () => {
      const { controller, model, press, move } = setup();
      press({ groupId: 'der' }, 40, 10);

      model.dispatch({ type: 'removeGroup', groupId: 'der' });
      move(550, 300);

      expect(controller.dragging).toBe(false);
    });

    it('si cambia el layout, lo que se enseña se vuelve a calcular', () => {
      const { model, press, move, shown } = setup();
      press({ panelId: 'b' }, 40, 10);
      move(550, 300);
      expect(shown()).toEqual([300, 0, 500, 600]);

      model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });

      expect(shown()).toEqual([400, 0, 400, 600]);
    });

    it('un panel nuevo no depende del layout: sigue arrastrándose', () => {
      const { controller, model, press, move } = setup();
      press({ panel: { id: 'n' } }, 40, 10);
      move(550, 300);

      model.dispatch({ type: 'removePanel', panelId: 'b' });

      expect(controller.dragging).toBe(true);
    });
  });

  describe('otro documento', () => {
    it('escucha y pinta en el documento del dock, no en el global', () => {
      const other = document.implementation.createHTMLDocument('popout');
      const { model, press, move, release, overlay } = setup({ ownerDocument: other });
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(overlay()?.ownerDocument).toBe(other);

      release(550, 300);
      expect(sketch(model.state)).toBe('H[(a*) >(c b*)]');
    });
  });
});

describe('DragController con más de una raíz', () => {
  /**
   * Tamaño de la raíz de la ventana, en los tests. Cabe a la derecha del dock
   * dentro de la página de jsdom, que mide 1024 × 768.
   */
  const HOSTED = { width: 200, height: 140 };

  /**
   * `H[(a* b) (c*)]` y la ventana `w1`, con el grupo `pop`: `(d* e)`.
   *
   * @returns {LayoutInput}
   */
  const withWindow = () => ({
    ...twoGroups(),
    windows: [
      {
        id: 'w1',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        root: { type: 'group', id: 'pop', panels: [{ id: 'd', title: 'Vídeo' }, { id: 'e' }] },
      },
    ],
  });

  /**
   * Dock con la ventana `w1` pintada en su propia raíz, de 200 × 140.
   *
   * @param {Object} [options]
   * @param {Document} [options.doc] Documento de esa raíz. Por defecto, el
   *   del dock.
   * @param {{ x: number, y: number }} [options.corner] Dónde está dentro de
   *   su ventana.
   * @param {Parameters<typeof setup>[0]} [options.dock]
   */
  function setupHosted({ doc = document, corner = { x: 815, y: 20 }, dock = {} } = {}) {
    const result = setup({ layout: withWindow(), ...dock });
    const { model, surfaces, setRectOf, controller } = result;

    const root = doc.createElement('div');
    doc.body.appendChild(root);
    root.getBoundingClientRect = () => domRect(corner.x, corner.y, HOSTED.width, HOSTED.height);

    /** @param {LayoutState} state */
    const layoutOf = (state) => {
      const tree = findWindow(state, 'w1')?.root;
      return tree ? computeLayout(tree, HOSTED.width, HOSTED.height, () => ({})) : null;
    };
    /** @returns {GridRender} */
    const paint = () => ({ state: model.state, layout: layoutOf(model.state), ...HOSTED });
    let render = paint();
    model.onDidChange(() => {
      render = paint();
    });
    /** @type {DragSurface} */
    const surface = { element: root, windowId: 'w1', getRender: () => render };
    surfaces.push(surface);
    // Como el dock: el hueco de un grupo de esa ventana cuenta desde su raíz.
    setRectOf((state, groupId) =>
      getWindowOf(state, groupId)?.id === 'w1' ? layoutOf(state)?.groups.get(groupId) : undefined,
    );

    /**
     * Coordenadas, en la ventana de la raíz, de un punto de ella.
     *
     * @param {number} x
     * @param {number} y
     */
    const inside = (x, y) => ({ clientX: corner.x + x, clientY: corner.y + y });

    /**
     * Pulsa dentro de la raíz de la ventana para arrastrar `source`.
     *
     * @param {DragSource} source
     */
    const pressInside = (source) => {
      const handle = root.appendChild(doc.createElement('div'));
      let started = false;
      handle.addEventListener('pointerdown', (event) => {
        started = controller.start(/** @type {PointerEvent} */ (event), source);
      });
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 1, button: 0, bubbles: true, ...inside(40, 10) }),
      );
      return started;
    };

    /** `[left, top, width, height]` de lo que se enseña en la raíz de la ventana. */
    const shownInside = () => {
      const found = /** @type {HTMLElement | null} */ (root.querySelector('.dock-drop-overlay'));
      if (!found || found.hidden) return null;
      return ['left', 'top', 'width', 'height'].map((property) => parseFloat(found.style.getPropertyValue(property)));
    };
    return { ...result, root, surface, pressInside, inside, shownInside };
  }

  describe('en el mismo documento', () => {
    it('lo que se suelta sobre la raíz de una ventana cae en ella', () => {
      const { model, press, pointer, inside, shownInside, shown } = setupHosted();
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...inside(100, 100) });

      // El sitio se enseña en esa raíz, con sus coordenadas.
      expect(shownInside()).toEqual([0, 0, 200, 140]);
      expect(shown()).toBeNull();

      pointer('pointerup', inside(100, 100));

      expect(sketch(model.state)).toBe('H[(a*) (c*)] w1{>(d e b*)}');
    });

    it('junto a un borde de la raíz, cae a ese lado de todo lo que hay en la ventana', () => {
      const { model, press, pointer, inside, shownInside } = setupHosted();
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...inside(5, 100) });

      expect(shownInside()).toEqual([0, 0, 100, 140]);

      pointer('pointerup', inside(5, 100));

      expect(sketch(model.state)).toBe('H[(a*) (c*)] w1{H[>(b*) (d* e)]}');
    });

    it('la etiqueta pasa a la raíz que hay bajo el puntero, y vuelve', () => {
      const { element, root, press, move, pointer, inside } = setupHosted();
      press({ panelId: 'b' }, 40, 10);
      move(100, 100);
      const ghost = /** @type {HTMLElement} */ (element.querySelector('.dock-drag-ghost'));

      pointer('pointermove', { buttons: 1, ...inside(30, 60) });

      expect(ghost.parentElement).toBe(root);
      expect(ghost.style.transform).toBe('translate(30px, 60px)');

      move(100, 100);

      expect(ghost.parentElement).toBe(element);
      expect(ghost.style.transform).toBe('translate(100px, 100px)');
    });

    it('a quien propone destinos le llega la ventana y el puntero en coordenadas de su raíz', () => {
      const { controller, press, pointer, inside } = setupHosted();
      const resolver = vi.fn();
      controller.addResolver(resolver);
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...inside(30, 60) });

      expect(resolver).toHaveBeenLastCalledWith(expect.objectContaining({ windowId: 'w1', x: 30, y: 60 }));
    });

    it('lo que propone se enseña en la raíz en la que caería', () => {
      const { controller, press, move, shownInside, shown } = setupHosted();
      // Desde el dock, a la ventana que se pinta fuera.
      controller.addResolver(() => ({ key: 'a-la-ventana', target: { groupId: 'pop' } }));
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);

      expect(shownInside()).toEqual([0, 0, 200, 140]);
      expect(shown()).toBeNull();
    });

    it('el arrastre que empieza en la raíz de una ventana es de ella', () => {
      const { model, root, element, pressInside, pointer, inside, move, release } = setupHosted();

      expect(pressInside({ panelId: 'e' })).toBe(true);
      pointer('pointermove', { buttons: 1, ...inside(60, 40) });

      expect(vi.mocked(HTMLElement.prototype.setPointerCapture).mock.contexts).toEqual([root]);
      expect(root.classList.contains('dock-dragging')).toBe(true);
      expect(element.classList.contains('dock-dragging')).toBe(false);

      // Y cae en el dock si se suelta sobre él.
      move(550, 300);
      release(550, 300);

      expect(sketch(model.state)).toBe('H[(a* b) >(c e*)] w1{(d*)}');
      expect(root.classList.contains('dock-dragging')).toBe(false);
      expect(root.querySelector('.dock-drag-ghost, .dock-drop-overlay')).toBeNull();
    });

    it('dentro de su ventana, una pestaña se puede cambiar de sitio', () => {
      const { model, pressInside, pointer, inside, shownInside } = setupHosted();
      pressInside({ panelId: 'e' });

      pointer('pointermove', { buttons: 1, ...inside(195, 100) });

      expect(shownInside()).toEqual([100, 0, 100, 140]);

      pointer('pointerup', inside(195, 100));

      expect(sketch(model.state)).toBe('H[(a* b) (c*)] w1{H[(d*) >(e*)]}');
    });

    it('sobre la ventana que solo tiene lo que se arrastra no se puede soltar', () => {
      const { model, pressInside, pointer, inside, shownInside } = setupHosted();
      pressInside({ groupId: 'pop' });

      pointer('pointermove', { buttons: 1, ...inside(100, 100) });
      pointer('pointerup', inside(100, 100));

      expect(shownInside()).toBeNull();
      expect(sketch(model.state)).toBe('H[>(a* b) (c*)] w1{(d* e)}');
    });

    it('si su raíz aún no tiene tamaño, no se puede soltar en ella', () => {
      const { model, surface, press, pointer, inside, shownInside } = setupHosted();
      surface.getRender = () => ({ state: model.state, layout: null, ...HOSTED });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...inside(100, 100) });

      expect(shownInside()).toBeNull();
    });

    it('tampoco si el layout principal está vacío: lo que se suelta no acaba en él', () => {
      const { model, surface, press, pointer, inside, shown, shownInside } = setupHosted({
        dock: { layout: { version: 1, windows: withWindow().windows } },
      });
      surface.getRender = () => ({ state: model.state, layout: null, ...HOSTED });
      press({ panel: { id: 'nuevo' } }, 40, 10);

      pointer('pointermove', { buttons: 1, ...inside(100, 100) });

      expect(shownInside()).toBeNull();
      expect(shown()).toBeNull();
    });

    describe('con la ventana popout', () => {
      /** La ventana `w1`, popout. @returns {LayoutInput} */
      const withPopout = () => {
        const layout = withWindow();
        return { ...layout, windows: (layout.windows ?? []).map((item) => ({ ...item, popout: true })) };
      };
      /** Sitio que tendría la ventana flotando sobre el dock. */
      const FLOATING = { x: 300, y: 200, width: 400, height: 300 };

      it('si al soltar deja de serlo, su sitio se enseña en el dock, donde va a flotar', () => {
        const { controller, setRectOf, pressInside, move, shown, shownInside } = setupHosted({
          dock: { layout: withPopout() },
        });
        const rectOf = vi.fn((_state, _groupId, floating) => (floating ? FLOATING : undefined));
        setRectOf(rectOf);
        controller.addResolver(() => ({ key: 'flota', target: { position: 'window', bounds: { x: 300, y: 200 } } }));
        pressInside({ groupId: 'pop' });

        move(550, 300);

        expect(rectOf).toHaveBeenLastCalledWith(expect.anything(), 'pop', true);
        expect(shown()).toEqual([300, 200, 400, 300]);
        expect(shownInside()).toBeNull();
      });

      it('si sigue siéndolo, se enseña en su raíz', () => {
        const { controller, pressInside, move, shown, shownInside } = setupHosted({ dock: { layout: withPopout() } });
        controller.addResolver(() => ({
          key: 'fuera',
          target: { position: 'window', popout: true, bounds: { x: 300, y: 200 } },
        }));
        pressInside({ groupId: 'pop' });

        move(550, 300);

        expect(shownInside()).toEqual([0, 0, 200, 140]);
        expect(shown()).toBeNull();
      });

      it('la que no era popout sigue en su raíz, aunque tampoco lo sea después', () => {
        const { controller, pressInside, move, shown, shownInside } = setupHosted();
        controller.addResolver(() => ({ key: 'flota', target: { position: 'window', bounds: { x: 300, y: 200 } } }));
        pressInside({ groupId: 'pop' });

        move(550, 300);

        expect(shownInside()).toEqual([0, 0, 200, 140]);
        expect(shown()).toBeNull();
      });
    });

    it('si la raíz del arrastre desaparece, el arrastre termina', () => {
      const { controller, surfaces, root, pressInside, pointer, inside } = setupHosted();
      pressInside({ panelId: 'e' });
      pointer('pointermove', { buttons: 1, ...inside(60, 40) });
      expect(controller.dragging).toBe(true);

      surfaces.length = 0;
      controller.refresh();

      expect(controller.dragging).toBe(false);
      expect(root.querySelector('.dock-drag-ghost')).toBeNull();
    });

    it('fuera de las dos raíces, dentro de la ventana, no hay dónde soltar', () => {
      const { controller, press, pointer, shown, shownInside } = setupHosted();
      const outside = vi.fn();
      controller.addResolver(outside, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, clientX: 900, clientY: 700 });

      expect(shown()).toBeNull();
      expect(shownInside()).toBeNull();
      expect(outside).not.toHaveBeenCalled();
    });
  });

  describe('en otra ventana del navegador', () => {
    /**
     * Otra ventana, de 500 × 400 de página, con la esquina en (2000, 100) de
     * la pantalla, 8 px de borde y 72 px de título.
     */
    function otherWindow() {
      const frame = document.body.appendChild(document.createElement('iframe'));
      const view = /** @type {Window} */ (frame.contentWindow);
      for (const [name, value] of Object.entries({
        screenX: 2000,
        screenY: 100,
        innerWidth: 500,
        innerHeight: 400,
        outerWidth: 516,
        outerHeight: 480,
      })) {
        Object.defineProperty(view, name, { configurable: true, value });
      }
      // jsdom no implementa la captura de puntero, tampoco en esa ventana.
      Object.assign(/** @type {any} */ (view).HTMLElement.prototype, {
        setPointerCapture: vi.fn(),
        releasePointerCapture: vi.fn(),
        hasPointerCapture: vi.fn(() => false),
      });
      return view;
    }

    /**
     * Posición, en la pantalla, de un punto de la página de esa ventana.
     *
     * @param {number} x
     * @param {number} y
     */
    const onScreen = (x, y) => ({ screenX: 2000 + 8 + x, screenY: 100 + 72 + y });

    /** Coordenadas, en la ventana del dock, de un punto que queda fuera de su página. */
    const AWAY = { clientX: 3000, clientY: 200 };

    it('el puntero se sitúa en ella con su posición en la pantalla', () => {
      const view = otherWindow();
      const { model, root, press, pointer, shownInside } = setupHosted({
        doc: view.document,
        corner: { x: 20, y: 30 },
      });
      press({ panelId: 'b' }, 40, 10);

      // La raíz empieza en (20, 30) de su página: el puntero está en (100, 100) de la raíz.
      pointer('pointermove', { buttons: 1, ...AWAY, ...onScreen(120, 130) });

      expect(shownInside()).toEqual([0, 0, 200, 140]);
      const ghost = /** @type {HTMLElement} */ (root.querySelector('.dock-drag-ghost'));
      expect(ghost.ownerDocument).toBe(view.document);
      expect(ghost.style.transform).toBe('translate(100px, 100px)');

      pointer('pointerup', { ...AWAY, ...onScreen(120, 130) });

      expect(sketch(model.state)).toBe('H[(a*) (c*)] w1{>(d e b*)}');
    });

    it('con el puntero ya visto en ella, cuenta lo que mide de verdad su marco', () => {
      const view = otherWindow();
      const { controller, press, pointer, shownInside } = setupHosted({ doc: view.document, corner: { x: 0, y: 0 } });
      // Con una barra a la izquierda de 150 px y 100 px por arriba.
      const entering = { view, clientX: 10, clientY: 10, screenX: 2000 + 150 + 10, screenY: 100 + 100 + 10 };
      controller.calibrate(new MouseEvent('pointerenter', entering));
      press({ panelId: 'b' }, 40, 10);

      // Con los bordes supuestos, este punto quedaría fuera de la raíz.
      pointer('pointermove', { buttons: 1, ...AWAY, screenX: 2000 + 150 + 100, screenY: 100 + 100 + 100 });
      expect(shownInside()).toEqual([0, 0, 200, 140]);

      pointer('pointermove', { buttons: 1, ...AWAY, screenX: 2000 + 150 + 5, screenY: 100 + 100 + 100 });
      expect(shownInside()).toEqual([0, 0, 100, 140]);
    });

    it('sigue valiendo si la ventana se mueve después', () => {
      const view = otherWindow();
      const { controller, press, pointer, shownInside } = setupHosted({ doc: view.document, corner: { x: 0, y: 0 } });
      const entering = { view, clientX: 10, clientY: 10, screenX: 2000 + 40 + 10, screenY: 100 + 100 + 10 };
      controller.calibrate(new MouseEvent('pointerenter', entering));
      Object.defineProperty(view, 'screenX', { configurable: true, value: 2500 });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY, screenX: 2500 + 40 + 5, screenY: 100 + 100 + 100 });

      expect(shownInside()).toEqual([0, 0, 100, 140]);
    });

    it('dentro de la página de la ventana del arrastre, manda esa ventana', () => {
      const view = otherWindow();
      const { press, pointer, shown, shownInside } = setupHosted({ doc: view.document, corner: { x: 0, y: 0 } });
      press({ panelId: 'b' }, 40, 10);

      // El punto está sobre las dos ventanas: la del dock es la que se ha pulsado.
      pointer('pointermove', { buttons: 1, ...at(550, 300), ...onScreen(100, 100) });

      expect(shown()).toEqual([300, 0, 500, 600]);
      expect(shownInside()).toBeNull();
    });

    it('el arrastre que empieza en ella lo mueven los eventos de su documento', () => {
      const view = otherWindow();
      const { model, controller, pressInside, pointer, shown } = setupHosted({
        doc: view.document,
        corner: { x: 0, y: 0 },
      });
      // El dock está en (10, 20) de su página, y esa ventana, en la esquina de la pantalla.
      pressInside({ panelId: 'e' });
      const body = view.document.body;

      // Los del documento del dock no cuentan.
      pointer('pointermove', { buttons: 1, ...at(550, 300) });
      expect(controller.dragging).toBe(false);

      pointer('pointermove', { buttons: 1, clientX: 60, clientY: 40 }, body);
      expect(controller.dragging).toBe(true);

      // Fuera de la página de su ventana, sobre el dock: (550, 300) de él.
      pointer('pointermove', { buttons: 1, clientX: -900, clientY: 40, screenX: 560, screenY: 320 }, body);
      expect(shown()).toEqual([300, 0, 500, 600]);

      pointer('pointerup', { clientX: -900, clientY: 40, screenX: 560, screenY: 320 }, body);
      expect(sketch(model.state)).toBe('H[(a* b) >(c e*)] w1{(d*)}');
    });

    it('si hay más de una en ese punto de la pantalla, la última en la que se vio el puntero', () => {
      const first = otherWindow();
      const second = otherWindow();
      const { model, controller, surfaces, press, pointer, shownInside } = setupHosted({
        doc: first.document,
        corner: { x: 0, y: 0 },
      });
      const other = second.document.body.appendChild(second.document.createElement('div'));
      other.getBoundingClientRect = () => domRect(0, 0, HOSTED.width, HOSTED.height);
      surfaces.push({
        element: other,
        windowId: 'otra',
        getRender: () => ({ state: model.state, layout: null, ...HOSTED }),
      });
      /** @param {Window} view */
      const seen = (view) => controller.calibrate(new MouseEvent('pointerenter', { view, ...onScreen(0, 0) }));
      seen(second);
      seen(first);
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY, ...onScreen(100, 100) });
      expect(shownInside()).toEqual([0, 0, 200, 140]);

      seen(second);
      pointer('pointermove', { buttons: 1, ...AWAY, ...onScreen(101, 100) });
      expect(shownInside()).toBeNull();
    });
  });

  describe('fuera de todas las ventanas', () => {
    /** Coordenadas de un punto que queda fuera de la página del dock. */
    const AWAY = { clientX: -200, clientY: 300, screenX: 4000, screenY: 500 };
    /** @type {import('./drag-controller.js').DropProposal} */
    const NEW_WINDOW = {
      key: 'fuera',
      target: { position: 'window', bounds: { x: 4000, y: 500, width: 300, height: 200 } },
    };

    it('sin nadie que proponga, no se puede soltar', () => {
      const { model, press, pointer, shown } = setup();
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY });
      pointer('pointerup', AWAY);

      expect(shown()).toBeNull();
      expect(sketch(model.state)).toBe('H[>(a* b) (c*)]');
    });

    it('vale lo que proponga quien decide ahí, sin sitio que enseñar', () => {
      const { model, controller, press, pointer, overlay } = setup();
      const resolver = vi.fn(() => NEW_WINDOW);
      controller.addResolver(resolver, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY });

      expect(overlay()?.hidden).toBe(true);
      // El puntero, en coordenadas del dock, aunque quede fuera; y en las de la pantalla.
      expect(resolver).toHaveBeenLastCalledWith({
        source: { panelId: 'b' },
        state: model.state,
        x: -210,
        y: 280,
        screenX: 4000,
        screenY: 500,
        shiftKey: false,
      });

      pointer('pointerup', AWAY);

      expect(sketch(model.state)).toBe('H[(a*) (c*)] w2{>(b*)}');
      expect(model.state.windows[0]).toMatchObject({ x: 4000, y: 500, width: 300, height: 200 });
    });

    it('a los que deciden sobre el dock no se les pregunta ahí, ni a este sobre el dock', () => {
      const { controller, press, move, pointer } = setup();
      const inside = vi.fn();
      const outside = vi.fn();
      controller.addResolver(inside);
      controller.addResolver(outside, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(inside).toHaveBeenCalledOnce();
      expect(outside).not.toHaveBeenCalled();

      pointer('pointermove', { buttons: 1, ...AWAY });
      expect(inside).toHaveBeenCalledOnce();
      expect(outside).toHaveBeenCalledOnce();
    });

    it('la etiqueta se queda en la raíz del arrastre', () => {
      const { element, controller, press, pointer, ghost } = setup();
      controller.addResolver(() => NEW_WINDOW, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY });

      expect(ghost()?.parentElement).toBe(element);
      expect(ghost()?.style.transform).toBe('translate(-210px, 280px)');
    });

    it('`canDrop` tiene la última palabra, y se le pregunta una vez por destino', () => {
      const canDrop = vi.fn(() => false);
      const { model, controller, press, pointer } = setup({ canDrop });
      controller.addResolver(() => NEW_WINDOW, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY });
      pointer('pointermove', { buttons: 1, ...AWAY, screenX: 4010 });
      pointer('pointerup', AWAY);

      expect(canDrop).toHaveBeenCalledOnce();
      expect(sketch(model.state)).toBe('H[>(a* b) (c*)]');
    });

    it('un destino de fuera no se confunde con uno del dock que se llame igual', () => {
      const canDrop = vi.fn(() => true);
      const { controller, press, move, pointer } = setup({ canDrop });
      controller.addResolver(() => ({ key: 'fuera', target: { position: 'window' } }));
      controller.addResolver(() => NEW_WINDOW, { outside: true });
      press({ panelId: 'b' }, 40, 10);

      move(550, 300);
      expect(canDrop).toHaveBeenCalledTimes(1);

      pointer('pointermove', { buttons: 1, ...AWAY });
      expect(canDrop).toHaveBeenCalledTimes(2);
    });

    it('al volver al dock, se enseña otra vez el sitio', () => {
      const { controller, press, move, pointer, shown } = setup();
      controller.addResolver(() => NEW_WINDOW, { outside: true });
      press({ panelId: 'b' }, 40, 10);
      pointer('pointermove', { buttons: 1, ...AWAY });

      move(550, 300);

      expect(shown()).toEqual([300, 0, 500, 600]);
    });

    it('lo que devuelve `addResolver` lo retira', () => {
      const { controller, press, pointer } = setup();
      const resolver = vi.fn();
      controller.addResolver(resolver, { outside: true }).dispose();
      press({ panelId: 'b' }, 40, 10);

      pointer('pointermove', { buttons: 1, ...AWAY });

      expect(resolver).not.toHaveBeenCalled();
    });
  });
});
