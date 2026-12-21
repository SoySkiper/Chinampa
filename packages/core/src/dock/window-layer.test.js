import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyCommand } from '../model/commands.js';
import { LayoutModel } from '../model/layout-model.js';
import { fitWindow, WindowLayer } from './window-layer.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/serialize.js').GroupInput} GroupInput */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./window-layer.js').Slot} Slot */
/** @typedef {import('./window-layer.js').WindowFrame} WindowFrame */

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * @param {string} id
 * @returns {GroupInput}
 */
const group = (id) => ({ type: 'group', id, panels: [{ id: `p${id}` }] });

/**
 * `(a*)` y, flotando encima, la ventana `w1` con `(b)` y la `w2` con
 * `H[c d]`, en la que `c` mide 100 de ancho.
 *
 * @returns {LayoutInput}
 */
const twoWindows = () => ({
  version: 1,
  root: group('a'),
  windows: [
    { id: 'w1', x: 10, y: 20, width: 300, height: 200, root: group('b') },
    {
      id: 'w2',
      x: 400,
      y: 100,
      width: 300,
      height: 200,
      root: { type: 'branch', id: 'r2', orientation: 'horizontal', children: [group('c'), group('d')], sizes: [100, 200] },
    },
  ],
});

/**
 * @param {Object} [options]
 * @param {[number, number] | null} [options.size] Tamaño del dock; `null` para
 *   no dárselo todavía.
 * @param {boolean} [options.locked]
 */
function setup({ size = [800, 600], locked } = {}) {
  const model = new LayoutModel({ layout: twoWindows() });
  /** Id de grupo → su vista. @type {Map<string, ReturnType<typeof createView>>} */
  const views = new Map();
  const createGroupView = vi.fn((/** @type {GroupNode} */ node) => {
    const view = createView();
    views.set(node.id, view);
    return view;
  });
  const onError = vi.fn();

  const container = document.createElement('div');
  document.body.appendChild(container);
  const layer = new WindowLayer(container, { model, createGroupView, locked, onError });
  // Como el dock: avisa a la capa de cada cambio del modelo.
  model.onDidChange((change) => layer.sync(change));
  if (size) layer.layout(size[0], size[1]);

  /** @param {string} id */
  const frame = (id) => {
    const element = container.querySelector(`:scope > .dock-window[data-window-id="${id}"]`);
    if (!(element instanceof HTMLElement)) throw new Error(`No hay marco para la ventana "${id}"`);
    return element;
  };
  return { model, layer, container, createGroupView, onError, views, frame };
}

function createView() {
  return {
    element: document.createElement('div'),
    minimumWidth: 100,
    minimumHeight: 80,
    update: vi.fn(),
    layout: vi.fn(),
    dispose: vi.fn(),
  };
}

/** @param {ParentNode} parent */
const cellIds = (parent) =>
  [...parent.querySelectorAll('.dock-grid-cell')].map((element) => element.getAttribute('data-group-id'));

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

describe('fitWindow', () => {
  it('deja como está una ventana que cabe', () => {
    expect(fitWindow({ x: 100, y: 50, width: 400, height: 300 }, 800, 600)).toEqual({
      x: 100,
      y: 50,
      width: 400,
      height: 300,
    });
  });

  it('mete dentro la que se sale por la derecha o por abajo', () => {
    expect(fitWindow({ x: 700, y: 500, width: 400, height: 300 }, 800, 600)).toMatchObject({ x: 400, y: 300 });
  });

  it('y la que se sale por la izquierda o por arriba', () => {
    expect(fitWindow({ x: -50, y: -10, width: 400, height: 300 }, 800, 600)).toMatchObject({ x: 0, y: 0 });
  });

  it('encoge la que es más grande que el hueco', () => {
    expect(fitWindow({ x: 100, y: 50, width: 1000, height: 900 }, 800, 600)).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
    });
  });

  it('no la baja de su mínimo, aunque no quepa', () => {
    expect(fitWindow({ x: 100, y: 50, width: 400, height: 300 }, 200, 100, { width: 300, height: 150 })).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 150,
    });
    expect(fitWindow({ x: 0, y: 0, width: 20, height: 10 }, 800, 600, { width: 100, height: 80 })).toMatchObject({
      width: 100,
      height: 80,
    });
  });

  it('no la pasa de su máximo, y si es menor que el mínimo manda el mínimo', () => {
    const bounds = { x: 100, y: 50, width: 400, height: 300 };

    expect(fitWindow(bounds, 800, 600, undefined, { width: 250, height: Infinity })).toEqual({
      x: 100,
      y: 50,
      width: 250,
      height: 300,
    });
    expect(fitWindow(bounds, 800, 600, { width: 300, height: 80 }, { width: 250, height: 100 })).toMatchObject({
      width: 300,
      height: 100,
    });
  });

  it('da píxeles enteros', () => {
    expect(fitWindow({ x: 10.4, y: 20.6, width: 300.6, height: 199.5 }, 800, 600)).toEqual({
      x: 10,
      y: 21,
      width: 301,
      height: 200,
    });
  });
});

describe('WindowLayer', () => {
  describe('marcos', () => {
    it('crea uno por ventana, hijo directo del contenedor, con un grid para su árbol', () => {
      const { container, frame, createGroupView } = setup();

      expect([...container.children].map((element) => element.className)).toEqual(['dock-window', 'dock-window']);
      expect(cellIds(frame('w1'))).toEqual(['b']);
      expect(cellIds(frame('w2'))).toEqual(['c', 'd']);
      // El grupo del layout principal no es cosa suya.
      expect(createGroupView.mock.calls.map(([node]) => node.id)).toEqual(['b', 'c', 'd']);
    });

    it('los coloca donde dicen las medidas de cada ventana y reparte su hueco entre sus grupos', () => {
      const { frame, views } = setup();

      expect(box(frame('w1'))).toEqual([10, 20, 300, 200]);
      expect(box(frame('w2'))).toEqual([400, 100, 300, 200]);
      expect(views.get('c')?.layout).toHaveBeenLastCalledWith(100, 200);
      expect(views.get('d')?.layout).toHaveBeenLastCalledWith(200, 200);
    });

    it('no les da sitio mientras el dock no tiene tamaño', () => {
      const { layer, frame } = setup({ size: null });

      expect(layer.size).toBe(2);
      expect(frame('w1').style.left).toBe('');
      expect(layer.areas).toEqual([]);

      layer.layout(800, 600);

      expect(box(frame('w1'))).toEqual([10, 20, 300, 200]);
      expect(layer.areas).toHaveLength(2);
    });

    it('la última ventana tiene el nivel más alto, y la del grupo con el foco está marcada', () => {
      const { model, frame } = setup();
      /** @param {string} id */
      const level = (id) => frame(id).style.getPropertyValue('--dock-window-z');

      expect([level('w1'), level('w2')]).toEqual(['10', '13']);
      expect(frame('w2').classList.contains('dock-window-active')).toBe(false);

      model.dispatch({ type: 'setActiveGroup', groupId: 'b' });

      expect([level('w1'), level('w2')]).toEqual(['13', '10']);
      expect(frame('w1').classList.contains('dock-window-active')).toBe(true);
    });

    it('al cambiar el tamaño del dock, vuelve a ajustar las que no caben', () => {
      const { layer, frame, views } = setup();

      layer.layout(500, 250);
      expect(box(frame('w2'))).toEqual([200, 50, 300, 200]);

      layer.layout(250, 150);
      expect(box(frame('w2'))).toEqual([0, 0, 250, 150]);
      expect(views.get('d')?.layout).toHaveBeenLastCalledWith(150, 150);

      layer.layout(800, 600);
      expect(box(frame('w2'))).toEqual([400, 100, 300, 200]);
    });

    it('un marco no baja del mínimo de sus grupos', () => {
      const { model, frame } = setup();

      model.dispatch({ type: 'updateWindow', windowId: 'w2', changes: { width: 50, height: 10 } });

      // `H[c d]`: dos grupos de 100 de ancho mínimo, uno al lado del otro.
      expect(box(frame('w2'))).toEqual([400, 100, 200, 80]);
    });

    it('`locked` bloquea los sashes de dentro, también en las ventanas que lleguen después', () => {
      const { model, layer, frame } = setup({ locked: true });
      const sash = () => frame('w2').querySelector('.dock-sash');

      expect(sash()?.classList.contains('dock-sash-disabled')).toBe(true);

      layer.locked = false;
      expect(sash()?.classList.contains('dock-sash-disabled')).toBe(false);

      layer.locked = true;
      model.dispatch({ type: 'moveGroup', groupId: 'c', target: { groupId: 'b', position: 'right' } });
      expect(frame('w1').querySelector('.dock-sash')?.classList.contains('dock-sash-disabled')).toBe(true);
    });
  });

  describe('sync', () => {
    it('crea el marco de una ventana nueva y la pone encima', () => {
      const { model, frame, layer } = setup();

      model.dispatch({
        type: 'movePanel',
        panelId: 'pa',
        target: { position: 'window', bounds: { x: 5, y: 6, width: 200, height: 150 } },
      });
      const [, , created] = model.state.windows;

      expect(layer.size).toBe(3);
      expect(box(frame(created.id))).toEqual([5, 6, 200, 150]);
      expect(frame(created.id).style.getPropertyValue('--dock-window-z')).toBe('16');
    });

    it('retira el marco de una ventana que desaparece y destruye las vistas de sus grupos', () => {
      const { model, container, views, layer } = setup();

      model.dispatch({ type: 'removeGroup', groupId: 'b' });

      expect(layer.size).toBe(1);
      expect(container.querySelector('[data-window-id="w1"]')).toBeNull();
      expect(views.get('b')?.dispose).toHaveBeenCalledTimes(1);
    });

    it('un grupo que pasa de una ventana a otra estrena vista en la nueva', () => {
      const { model, frame, views, createGroupView } = setup();
      const before = views.get('c');

      model.dispatch({ type: 'moveGroup', groupId: 'c', target: { groupId: 'b', position: 'bottom' } });

      expect(cellIds(frame('w1'))).toEqual(['b', 'c']);
      expect(cellIds(frame('w2'))).toEqual(['d']);
      expect(before?.dispose).toHaveBeenCalledTimes(1);
      expect(views.get('c')).not.toBe(before);
      expect(createGroupView).toHaveBeenCalledTimes(4);
    });

    it('mover una ventana no vuelve a repartir su hueco', () => {
      const { model, frame, views } = setup();
      const layouts = views.get('b')?.layout.mock.calls.length;

      model.dispatch({ type: 'updateWindow', windowId: 'w1', changes: { x: 50, y: 60 } });

      expect(box(frame('w1'))).toEqual([50, 60, 300, 200]);
      expect(views.get('b')?.layout.mock.calls.length).toBe(layouts);
    });
  });

  describe('consultas', () => {
    it('`areas` da las ventanas de la de más arriba a la de más abajo, con lo último que han pintado', () => {
      const { layer, model } = setup();
      const [top, bottom] = layer.areas;

      expect([top.windowId, bottom.windowId]).toEqual(['w2', 'w1']);
      expect(top.rect).toEqual({ x: 400, y: 100, width: 300, height: 200 });
      expect(top.render.layout?.groups.get('d')).toEqual({ x: 100, y: 0, width: 200, height: 200 });
      expect(top.layoutOf(model.state)?.groups.get('c')).toEqual({ x: 0, y: 0, width: 100, height: 200 });
    });

    it('`collect` añade el hueco de cada grupo, en coordenadas del dock y con el nivel de su contenido', () => {
      const { layer } = setup();
      /** @type {Map<string, Slot>} */
      const slots = new Map([['a', { x: 0, y: 0, width: 800, height: 600 }]]);

      layer.collect(slots);

      expect(Object.fromEntries(slots)).toEqual({
        a: { x: 0, y: 0, width: 800, height: 600 },
        b: { x: 10, y: 20, width: 300, height: 200, z: 11 },
        c: { x: 400, y: 100, width: 100, height: 200, z: 14 },
        d: { x: 500, y: 100, width: 200, height: 200, z: 14 },
      });
    });

    it('`rectOf` dice dónde quedaría un grupo en otro estado, si está en una ventana', () => {
      const { layer, model } = setup();
      const state = applyCommand(model.state, {
        type: 'movePanel',
        panelId: 'pa',
        target: { groupId: 'b', position: 'right' },
      });
      const created = /** @type {string} */ (state.activeGroupId);

      expect(layer.rectOf(state, created)).toEqual({ x: 160, y: 20, width: 150, height: 200 });
      expect(layer.rectOf(model.state, 'a')).toBeUndefined();
      expect(layer.rectOf(model.state, 'no-existe')).toBeUndefined();
    });
  });

  describe('sitio reservado en el marco', () => {
    /** Capa en la que cada marco reserva `inset` píxeles arriba. @param {number} inset */
    const setupWithInset = (inset) => {
      const onDidInset = vi.fn();
      const result = setup();
      /** @type {Map<string, WindowFrame>} */
      const frames = new Map();
      result.layer.decorate((frame) => void frames.set(frame.id, frame));
      const set = (/** @type {string} */ id) => {
        /** @type {WindowFrame} */ (frames.get(id)).inset = inset;
      };
      return { ...result, frames, set, onDidInset };
    };

    it('por defecto no reserva nada', () => {
      const { frames } = setupWithInset(0);

      expect(frames.get('w1')?.inset).toBe(0);
      expect(frames.get('w1')?.minimumSize).toEqual({ width: 100, height: 80 });
    });

    it('lo reservado queda arriba, dentro del tamaño de la ventana, y los grupos se reparten el resto', () => {
      const { layer, frame, set } = setupWithInset(20);

      set('w2');

      expect(box(frame('w2'))).toEqual([400, 100, 300, 200]);
      expect(frame('w2').style.paddingTop).toBe('20px');
      /** @type {Map<string, Slot>} */
      const slots = new Map();
      layer.collect(slots);
      expect(slots.get('c')).toEqual({ x: 400, y: 120, width: 100, height: 180, z: 14 });
      expect(slots.get('b')).toEqual({ x: 10, y: 20, width: 300, height: 200, z: 11 });
    });

    it('cuenta en el mínimo y en el máximo de la ventana', () => {
      const { frames, set } = setupWithInset(20);

      set('w1');

      expect(frames.get('w1')?.minimumSize).toEqual({ width: 100, height: 100 });
      expect(frames.get('w1')?.maximumSize).toEqual({ width: Infinity, height: Infinity });
    });

    it('lo que se suelta en la ventana cae en sus grupos, no en lo reservado', () => {
      const { layer, model, set } = setupWithInset(20);

      set('w2');

      const [top] = layer.areas;
      expect(top.rect).toEqual({ x: 400, y: 120, width: 300, height: 180 });
      expect(layer.rectOf(model.state, 'd')).toEqual({ x: 500, y: 120, width: 200, height: 180 });
    });

    it('avisa cuando cambia, con la ventana ya pintada', () => {
      const model = new LayoutModel({ layout: twoWindows() });
      const container = document.body.appendChild(document.createElement('div'));
      const onDidInset = vi.fn();
      const layer = new WindowLayer(container, { model, createGroupView: createView, onError: vi.fn(), onDidInset });
      layer.layout(800, 600);
      /** @type {WindowFrame[]} */
      const frames = [];
      layer.decorate((frame) => void frames.push(frame));

      frames[0].inset = 20;
      frames[0].inset = 20;

      expect(onDidInset).toHaveBeenCalledTimes(1);
    });
  });

  describe('decorate', () => {
    it('se aplica al marco de cada ventana, a las que hay y a las que vengan', () => {
      const { layer, model, frame } = setup();
      /** @type {WindowFrame[]} */
      const frames = [];
      layer.decorate((item) => void frames.push(item));

      expect(frames.map((item) => item.id)).toEqual(['w1', 'w2']);
      expect(frames[0].element).toBe(frame('w1'));
      expect(frames[0].rect).toEqual({ x: 10, y: 20, width: 300, height: 200 });
      expect(frames[1].minimumSize).toEqual({ width: 200, height: 80 });
      expect(frames[1].maximumSize).toEqual({ width: Infinity, height: Infinity });

      model.dispatch({ type: 'movePanel', panelId: 'pa', target: { position: 'window' } });

      expect(frames).toHaveLength(3);
      expect(frames[2].id).toBe(model.state.windows[2].id);
    });

    it('`rect` de un marco sigue al sitio en el que se pinta', () => {
      const { layer, model } = setup();
      /** @type {WindowFrame[]} */
      const frames = [];
      layer.decorate((item) => void frames.push(item));

      model.dispatch({ type: 'updateWindow', windowId: 'w1', changes: { x: 700 } });

      expect(frames[0].rect).toEqual({ x: 500, y: 20, width: 300, height: 200 });
    });

    it('lo que devuelve se libera cuando la ventana desaparece', () => {
      const { layer, model } = setup();
      /** @type {Map<string, import('vitest').Mock>} */
      const disposed = new Map();
      layer.decorate((item) => {
        const dispose = vi.fn();
        disposed.set(item.id, dispose);
        return { dispose };
      });

      model.dispatch({ type: 'removeGroup', groupId: 'b' });

      expect(disposed.get('w1')).toHaveBeenCalledTimes(1);
      expect(disposed.get('w2')).not.toHaveBeenCalled();
    });

    it('al retirar el decorador, se libera en todos los marcos y ya no se aplica a los nuevos', () => {
      const { layer, model } = setup();
      const dispose = vi.fn();
      const decorator = vi.fn(() => ({ dispose }));
      const decoration = layer.decorate(decorator);

      decoration.dispose();
      decoration.dispose();
      model.dispatch({ type: 'movePanel', panelId: 'pa', target: { position: 'window' } });

      expect(dispose).toHaveBeenCalledTimes(2);
      expect(decorator).toHaveBeenCalledTimes(2);
    });

    it('un decorador que falla no impide pintar la ventana: el error va a `onError`', () => {
      const { layer, onError, frame } = setup();
      const error = new Error('decorador roto');

      layer.decorate(() => {
        throw error;
      });

      expect(onError).toHaveBeenCalledTimes(2);
      expect(onError).toHaveBeenCalledWith(error);
      expect(cellIds(frame('w1'))).toEqual(['b']);
    });
  });

  describe('dispose', () => {
    it('retira los marcos, destruye las vistas y libera los decoradores', () => {
      const { layer, model, container, views } = setup();
      const dispose = vi.fn();
      layer.decorate(() => ({ dispose }));

      layer.dispose();
      layer.dispose();
      model.dispatch({ type: 'movePanel', panelId: 'pa', target: { position: 'window' } });

      expect(container.childElementCount).toBe(0);
      expect(layer.size).toBe(0);
      expect(dispose).toHaveBeenCalledTimes(2);
      for (const id of ['b', 'c', 'd']) expect(views.get(id)?.dispose).toHaveBeenCalledTimes(1);
    });
  });
});

describe('WindowLayer con un grupo maximizado', () => {
  /** @param {HTMLElement} element @param {string} name */
  const has = (element, name) => element.classList.contains(name);

  it('la ventana que lo tiene ocupa todo el dock, y las demás se ocultan', () => {
    const { model, frame } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    expect(box(frame('w2'))).toEqual([0, 0, 800, 600]);
    expect(has(frame('w2'), 'dock-window-maximized')).toBe(true);
    expect(has(frame('w2'), 'dock-window-hidden')).toBe(false);
    expect(has(frame('w1'), 'dock-window-hidden')).toBe(true);
    expect(has(frame('w1'), 'dock-window-maximized')).toBe(false);
    // La que se oculta no se mueve de donde estaba.
    expect(box(frame('w1'))).toEqual([10, 20, 300, 200]);
  });

  it('dentro de ella, el grupo ocupa todo el marco y su vecino se oculta', () => {
    const { model, frame, views } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    const [c, d] = /** @type {HTMLElement[]} */ ([...frame('w2').querySelectorAll('.dock-grid-cell')]);
    expect(box(c)).toEqual([0, 0, 800, 600]);
    expect(has(c, 'dock-grid-cell-maximized')).toBe(true);
    expect(has(d, 'dock-grid-cell-hidden')).toBe(true);
    expect(views.get('c')?.layout).toHaveBeenLastCalledWith(800, 600);
  });

  it('la de un grupo que estaba debajo pasa arriba y es la que se ve', () => {
    const { model, frame } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    expect(model.state.windows.map((item) => item.id)).toEqual(['w2', 'w1']);
    expect(box(frame('w1'))).toEqual([0, 0, 800, 600]);
    expect(has(frame('w1'), 'dock-window-maximized')).toBe(true);
    expect(has(frame('w2'), 'dock-window-hidden')).toBe(true);
  });

  it('si el grupo es del layout principal, se ocultan todas', () => {
    const { model, frame } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

    expect(has(frame('w1'), 'dock-window-hidden')).toBe(true);
    expect(has(frame('w2'), 'dock-window-hidden')).toBe(true);
    expect(has(frame('w1'), 'dock-window-maximized')).toBe(false);
    expect(has(frame('w2'), 'dock-window-maximized')).toBe(false);
    expect(box(frame('w2'))).toEqual([400, 100, 300, 200]);
  });

  it('al restaurarlo, la ventana vuelve a su sitio y a su tamaño', () => {
    const { model, frame } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    model.dispatch({ type: 'restoreGroup' });

    expect(box(frame('w2'))).toEqual([400, 100, 300, 200]);
    expect(has(frame('w2'), 'dock-window-maximized')).toBe(false);
    expect(has(frame('w1'), 'dock-window-hidden')).toBe(false);
    const [c, d] = /** @type {HTMLElement[]} */ ([...frame('w2').querySelectorAll('.dock-grid-cell')]);
    expect(box(c)).toEqual([0, 0, 100, 200]);
    expect(box(d)).toEqual([100, 0, 200, 200]);
    // Sus medidas no han cambiado en ningún momento.
    expect(model.state.windows.find((item) => item.id === 'w2')).toMatchObject({ x: 400, y: 100, width: 300, height: 200 });
  });

  it('sigue el tamaño del dock', () => {
    const { model, layer, frame } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    layer.layout(1000, 700);

    expect(box(frame('w2'))).toEqual([0, 0, 1000, 700]);
  });

  it('vale también si el dock recibe su tamaño después', () => {
    const { model, layer, frame } = setup({ size: null });
    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    expect(has(frame('w2'), 'dock-window-maximized')).toBe(true);
    expect(has(frame('w1'), 'dock-window-hidden')).toBe(true);

    layer.layout(800, 600);

    expect(box(frame('w2'))).toEqual([0, 0, 800, 600]);
  });

  it('un plugin ve en `rect` el sitio que ocupa de verdad', () => {
    const { model, layer } = setup();
    /** @type {Map<string, WindowFrame>} */
    const frames = new Map();
    layer.decorate((frame) => void frames.set(frame.id, frame));

    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    expect(frames.get('w2')?.rect).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(frames.get('w1')?.rect).toEqual({ x: 10, y: 20, width: 300, height: 200 });
  });

  it('`areas` solo cuenta la ventana que se ve', () => {
    const { model, layer } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    expect(layer.areas.map((area) => area.windowId)).toEqual(['w2']);
    expect(layer.areas[0].rect).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect([...(layer.areas[0].render.layout?.groups.keys() ?? [])]).toEqual(['c']);

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

    expect(layer.areas).toEqual([]);

    model.dispatch({ type: 'restoreGroup' });

    expect(layer.areas.map((area) => area.windowId)).toEqual(['w2', 'w1']);
  });

  it('`collect` solo añade el hueco del grupo maximizado', () => {
    const { model, layer } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });
    /** @type {Map<string, Slot>} */
    const slots = new Map();

    layer.collect(slots);

    expect(Object.fromEntries(slots)).toEqual({ c: { x: 0, y: 0, width: 800, height: 600, z: 14 } });

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });
    slots.clear();
    layer.collect(slots);

    expect(slots.size).toBe(0);
  });

  it('`rectOf` da el dock entero para el grupo maximizado, y nada para los que tapa', () => {
    const { model, layer } = setup();
    const state = applyCommand(model.state, { type: 'maximizeGroup', groupId: 'b' });

    expect(layer.rectOf(state, 'b')).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(layer.rectOf(state, 'c')).toBeUndefined();
    // Uno del layout principal no es cosa de las ventanas.
    expect(layer.rectOf(applyCommand(model.state, { type: 'maximizeGroup', groupId: 'a' }), 'a')).toBeUndefined();
  });
});

describe('WindowLayer con una ventana fuera del dock', () => {
  /** @param {HTMLElement} element @param {string} name */
  const has = (element, name) => element.classList.contains(name);

  /**
   * Pinta una ventana en la raíz de otro documento, como hace una popout.
   *
   * @param {WindowLayer} layer
   * @param {string} windowId
   * @param {[number, number] | null} [size] Tamaño de la raíz; `null` para no
   *   dárselo todavía.
   */
  function hostWindow(layer, windowId, size = [500, 400]) {
    const otherDocument = document.implementation.createHTMLDocument('popout');
    const root = otherDocument.body.appendChild(otherDocument.createElement('div'));
    const panels = root.appendChild(otherDocument.createElement('div'));
    /** Id de grupo → su vista. @type {Map<string, ReturnType<typeof createView>>} */
    const views = new Map();
    const createGroupView = vi.fn((/** @type {GroupNode} */ node) => {
      const view = createView();
      views.set(node.id, view);
      return view;
    });

    const hosted = layer.host(windowId, { element: root, panels, createGroupView });
    if (size) hosted.layout(size[0], size[1]);

    /** El marco de la ventana, si está en esta raíz. */
    const frame = () => /** @type {HTMLElement | null} */ (root.querySelector(':scope > .dock-window'));
    return { hosted, root, panels, views, createGroupView, otherDocument, frame };
  }

  describe('marco', () => {
    it('pasa a la raíz que se le da, delante de su capa de paneles', () => {
      const { layer, container } = setup();

      const { root, panels, otherDocument } = hostWindow(layer, 'w2');

      expect([...root.children].map((child) => child.className)).toEqual(['dock-window', '']);
      expect(root.lastElementChild).toBe(panels);
      expect(root.firstElementChild?.getAttribute('data-window-id')).toBe('w2');
      expect(root.firstElementChild?.ownerDocument).toBe(otherDocument);
      expect(cellIds(root)).toEqual(['c', 'd']);
      expect(container.querySelector('[data-window-id="w2"]')).toBeNull();
      expect(layer.size).toBe(2);
    });

    it('estrena marco, con las vistas que crea su raíz', () => {
      const { layer, views, createGroupView } = setup();
      createGroupView.mockClear();
      const before = [views.get('c'), views.get('d')];

      const hosted = hostWindow(layer, 'w2');

      for (const view of before) expect(view?.dispose).toHaveBeenCalledOnce();
      expect(hosted.createGroupView.mock.calls.map(([node]) => node.id)).toEqual(['c', 'd']);
      expect(createGroupView).not.toHaveBeenCalled();
      expect(hosted.frame()?.contains(hosted.views.get('c')?.element ?? null)).toBe(true);
    });

    it('ocupa su raíz entera, y no el sitio que dicen sus medidas', () => {
      const { layer, model } = setup();

      const { frame, views } = hostWindow(layer, 'w1');

      expect(box(/** @type {HTMLElement} */ (frame()))).toEqual([0, 0, 500, 400]);
      expect(views.get('b')?.layout).toHaveBeenLastCalledWith(500, 400);

      model.dispatch({ type: 'updateWindow', windowId: 'w1', changes: { x: 300, width: 200 } });

      expect(box(/** @type {HTMLElement} */ (frame()))).toEqual([0, 0, 500, 400]);
    });

    it('no tiene sitio hasta que la raíz tiene tamaño, y después lo sigue', () => {
      const { layer } = setup();

      const { hosted, frame } = hostWindow(layer, 'w1', null);
      const element = /** @type {HTMLElement} */ (frame());

      expect(element.style.width).toBe('');

      hosted.layout(500, 400);
      expect(box(element)).toEqual([0, 0, 500, 400]);

      hosted.layout(640, 480);
      expect(box(element)).toEqual([0, 0, 640, 480]);
    });

    it('no depende de que el dock tenga tamaño, ni lo sigue', () => {
      const { layer, frame } = setup({ size: null });

      const hosted = hostWindow(layer, 'w1');

      expect(box(/** @type {HTMLElement} */ (hosted.frame()))).toEqual([0, 0, 500, 400]);
      // La que sigue en el dock aún no tiene sitio.
      expect(frame('w2').style.width).toBe('');

      layer.layout(800, 600);

      expect(box(/** @type {HTMLElement} */ (hosted.frame()))).toEqual([0, 0, 500, 400]);
    });

    it('lleva `dock-window-active` mientras tiene el grupo con el foco', () => {
      const { layer, model } = setup();
      const { frame } = hostWindow(layer, 'w1');

      expect(has(/** @type {HTMLElement} */ (frame()), 'dock-window-active')).toBe(false);

      model.dispatch({ type: 'setActiveGroup', groupId: 'b' });

      expect(has(/** @type {HTMLElement} */ (frame()), 'dock-window-active')).toBe(true);
    });

    it('vale para una ventana que aún no existe: se pinta ahí en cuanto aparece', () => {
      const { layer, model, container, createGroupView } = setup();
      /** @type {import('../model/commands.js').LayoutCommand} */
      const command = { type: 'movePanel', panelId: 'pa', target: { groupId: 'b', position: 'window' } };
      const id = /** @type {string} */ (applyCommand(model.state, command).windows.at(-1)?.id);
      const hosted = hostWindow(layer, id);
      createGroupView.mockClear();

      expect(hosted.frame()).toBeNull();

      model.dispatch(command);

      expect(hosted.frame()?.getAttribute('data-window-id')).toBe(id);
      expect(box(/** @type {HTMLElement} */ (hosted.frame()))).toEqual([0, 0, 500, 400]);
      expect(container.querySelector(`[data-window-id="${id}"]`)).toBeNull();
      expect(createGroupView).not.toHaveBeenCalled();
    });

    it('si la ventana desaparece, su marco sale de la raíz', () => {
      const { layer, model } = setup();
      const { frame, views } = hostWindow(layer, 'w1');

      model.dispatch({ type: 'removeGroup', groupId: 'b' });

      expect(frame()).toBeNull();
      expect(views.get('b')?.dispose).toHaveBeenCalledOnce();
      expect(layer.size).toBe(1);
    });

    it('las demás siguen flotando sobre el dock', () => {
      const { layer, frame } = setup();

      hostWindow(layer, 'w2');

      expect(box(frame('w1'))).toEqual([10, 20, 300, 200]);
    });
  });

  describe('al liberarla', () => {
    it('vuelve al dock, con las medidas de su ventana y un marco nuevo', () => {
      const { layer, frame, views, createGroupView } = setup();
      const hosted = hostWindow(layer, 'w1');
      createGroupView.mockClear();

      hosted.hosted.dispose();

      expect(hosted.frame()).toBeNull();
      expect(box(frame('w1'))).toEqual([10, 20, 300, 200]);
      expect(hosted.views.get('b')?.dispose).toHaveBeenCalledOnce();
      expect(createGroupView.mock.calls.map(([node]) => node.id)).toEqual(['b']);
      expect(frame('w1').contains(views.get('b')?.element ?? null)).toBe(true);
    });

    it('hacerlo dos veces, o después de que desaparezca la ventana, no tiene efecto', () => {
      const { layer, model, createGroupView } = setup();
      const { hosted } = hostWindow(layer, 'w1');
      model.dispatch({ type: 'removeGroup', groupId: 'b' });
      createGroupView.mockClear();

      hosted.dispose();
      hosted.dispose();
      hosted.layout(300, 300);

      expect(createGroupView).not.toHaveBeenCalled();
      expect(layer.size).toBe(1);
    });

    it('si se pide pintarla en otro sitio, el anterior deja de contar', () => {
      const { layer } = setup();
      const first = hostWindow(layer, 'w1');

      const second = hostWindow(layer, 'w1', [320, 240]);

      expect(first.frame()).toBeNull();
      expect(box(/** @type {HTMLElement} */ (second.frame()))).toEqual([0, 0, 320, 240]);

      first.hosted.layout(900, 900);
      first.hosted.dispose();

      expect(box(/** @type {HTMLElement} */ (second.frame()))).toEqual([0, 0, 320, 240]);
    });
  });

  describe('consultas', () => {
    it('`areas` no la cuenta: no flota sobre el dock', () => {
      const { layer } = setup();

      hostWindow(layer, 'w2');

      expect(layer.areas.map((area) => area.windowId)).toEqual(['w1']);
    });

    it('`surfaces` da su raíz, con lo último que se ha pintado en ella', () => {
      const { layer, model } = setup();
      expect(layer.surfaces).toEqual([]);

      const { root } = hostWindow(layer, 'w1');
      const [surface] = layer.surfaces;

      expect(layer.surfaces).toHaveLength(1);
      expect(surface.element).toBe(root);
      expect(surface.windowId).toBe('w1');
      expect(surface.getRender()?.layout?.groups.get('b')).toEqual({ x: 0, y: 0, width: 500, height: 400 });

      model.dispatch({ type: 'movePanel', panelId: 'pa', target: { groupId: 'b', position: 'right' } });

      expect(surface.getRender()?.layout?.groups.get('b')).toEqual({ x: 0, y: 0, width: 250, height: 400 });
    });

    it('`surfaces` no da la raíz de una ventana que no existe', () => {
      const { layer, model } = setup();
      hostWindow(layer, 'w1');

      model.dispatch({ type: 'removeGroup', groupId: 'b' });

      expect(layer.surfaces).toEqual([]);
    });

    it('`collect` da sus huecos en coordenadas de su raíz, con la capa de esta', () => {
      const { layer } = setup();
      const { panels } = hostWindow(layer, 'w1');
      /** @type {Map<string, Slot>} */
      const slots = new Map();

      layer.collect(slots);

      expect(slots.get('b')).toEqual({ x: 0, y: 0, width: 500, height: 400, z: 11, layer: panels });
      expect(slots.get('c')?.layer).toBeUndefined();
    });

    it('`rectOf` da el hueco de un grupo dentro de su raíz', () => {
      const { layer, model } = setup();
      hostWindow(layer, 'w1');
      const state = applyCommand(model.state, {
        type: 'movePanel',
        panelId: 'pa',
        target: { groupId: 'b', position: 'right' },
      });

      expect(layer.rectOf(model.state, 'b')).toEqual({ x: 0, y: 0, width: 500, height: 400 });
      expect(layer.rectOf(state, /** @type {string} */ (state.activeGroupId))).toEqual({
        x: 250,
        y: 0,
        width: 250,
        height: 400,
      });
    });

    it('`rectOf` no da nada mientras la raíz no tiene tamaño', () => {
      const { layer, model } = setup();

      hostWindow(layer, 'w1', null);

      expect(layer.rectOf(model.state, 'b')).toBeUndefined();
    });

    it('`rectOf`, si se pide como si flotara, da el sitio que tendría la ventana en el dock', () => {
      const { layer, model } = setup();
      hostWindow(layer, 'w1');
      const state = applyCommand(model.state, { type: 'updateWindow', windowId: 'w1', changes: { x: 40, y: 60 } });

      expect(layer.rectOf(state, 'b', true)).toEqual({ x: 40, y: 60, width: 300, height: 200 });
      // Y no cabe fuera del dock, ni por debajo de lo que piden sus grupos.
      const far = applyCommand(model.state, {
        type: 'updateWindow',
        windowId: 'w1',
        changes: { x: 5000, width: 10 },
      });
      expect(layer.rectOf(far, 'b', true)).toEqual({ x: 700, y: 20, width: 100, height: 200 });
    });

    it('`rectOf`, como si flotara, no da nada mientras el dock no tiene tamaño', () => {
      const { layer, model } = setup({ size: null });
      hostWindow(layer, 'w1');

      expect(layer.rectOf(model.state, 'b', true)).toBeUndefined();
    });
  });

  describe('decorate', () => {
    it('el marco dice si la ventana se pinta fuera, y estrena decoración cada vez que cambia', () => {
      const { layer } = setup();
      /** @type {{ id: string, hosted: boolean, dispose: import('vitest').Mock }[]} */
      const seen = [];
      layer.decorate((frame) => {
        const dispose = vi.fn();
        seen.push({ id: frame.id, hosted: frame.hosted, dispose });
        return { dispose };
      });

      const { hosted } = hostWindow(layer, 'w1');

      expect(seen.map((item) => [item.id, item.hosted])).toEqual([
        ['w1', false],
        ['w2', false],
        ['w1', true],
      ]);
      expect(seen[0].dispose).toHaveBeenCalledOnce();
      expect(seen[1].dispose).not.toHaveBeenCalled();

      hosted.dispose();

      expect(seen.map((item) => item.hosted)).toEqual([false, false, true, false]);
      expect(seen[2].dispose).toHaveBeenCalledOnce();
    });

    it('`rect` es su raíz entera', () => {
      const { layer } = setup();
      /** @type {WindowFrame[]} */
      const frames = [];
      const { hosted } = hostWindow(layer, 'w1', null);
      layer.decorate((frame) => void frames.push(frame));
      const frame = /** @type {WindowFrame} */ (frames.find((item) => item.id === 'w1'));

      expect(frame.rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });

      hosted.layout(500, 400);

      expect(frame.rect).toEqual({ x: 0, y: 0, width: 500, height: 400 });
    });
  });

  describe('con un grupo maximizado', () => {
    it('el del dock no la oculta, y sí a las que flotan', () => {
      const { layer, model, frame } = setup();
      const hosted = hostWindow(layer, 'w2');

      model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

      expect(layer.maximizedOf(model.state)).toBe('a');
      expect(has(frame('w1'), 'dock-window-hidden')).toBe(true);
      expect(has(/** @type {HTMLElement} */ (hosted.frame()), 'dock-window-hidden')).toBe(false);
      expect(has(hosted.root, 'dock-maximized')).toBe(false);
      expect(cellIds(hosted.root)).toEqual(['c', 'd']);
      expect(hosted.root.querySelectorAll('.dock-grid-cell-hidden')).toHaveLength(0);
    });

    it('el de una ventana que flota tampoco', () => {
      const { layer, model, frame } = setup();
      const hosted = hostWindow(layer, 'w2');

      model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

      expect(has(frame('w1'), 'dock-window-maximized')).toBe(true);
      expect(has(/** @type {HTMLElement} */ (hosted.frame()), 'dock-window-hidden')).toBe(false);
      expect(hosted.root.querySelectorAll('.dock-grid-cell-hidden')).toHaveLength(0);
    });

    it('el suyo ocupa su raíz, que lleva `dock-maximized`, y no oculta nada del dock', () => {
      const { layer, model, frame } = setup();
      const hosted = hostWindow(layer, 'w2');

      model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

      const [c, d] = /** @type {HTMLElement[]} */ ([...hosted.root.querySelectorAll('.dock-grid-cell')]);
      expect(box(c)).toEqual([0, 0, 500, 400]);
      expect(has(c, 'dock-grid-cell-maximized')).toBe(true);
      expect(has(d, 'dock-grid-cell-hidden')).toBe(true);
      expect(has(hosted.root, 'dock-maximized')).toBe(true);
      expect(has(/** @type {HTMLElement} */ (hosted.frame()), 'dock-window-maximized')).toBe(true);
      // En el dock no cuenta.
      expect(layer.maximizedOf(model.state)).toBeNull();
      expect(has(frame('w1'), 'dock-window-hidden')).toBe(false);
      expect(layer.areas.map((area) => area.windowId)).toEqual(['w1']);

      model.dispatch({ type: 'restoreGroup' });

      expect(has(hosted.root, 'dock-maximized')).toBe(false);
      expect(has(d, 'dock-grid-cell-hidden')).toBe(false);
    });

    it('`rectOf` da su raíz entera para él, y a los del dock, su sitio de siempre', () => {
      const { layer, model } = setup();
      hostWindow(layer, 'w2');
      const state = applyCommand(model.state, { type: 'maximizeGroup', groupId: 'c' });

      expect(layer.rectOf(state, 'c')).toEqual({ x: 0, y: 0, width: 500, height: 400 });
      expect(layer.rectOf(state, 'd')).toBeUndefined();
      expect(layer.rectOf(state, 'b')).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    });

    it('al volver al dock con su grupo maximizado, pasa a ocuparlo entero y la raíz deja de estarlo', () => {
      const { layer, model, frame } = setup();
      const hosted = hostWindow(layer, 'w2');
      model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

      hosted.hosted.dispose();

      expect(has(hosted.root, 'dock-maximized')).toBe(false);
      expect(layer.maximizedOf(model.state)).toBe('c');
      expect(box(frame('w2'))).toEqual([0, 0, 800, 600]);
      expect(has(frame('w1'), 'dock-window-hidden')).toBe(true);
    });
  });

  it('`dispose` quita también los marcos que están fuera', () => {
    const { layer } = setup();
    const { frame, views, hosted } = hostWindow(layer, 'w1');

    layer.dispose();
    hosted.dispose();

    expect(frame()).toBeNull();
    expect(views.get('b')?.dispose).toHaveBeenCalledOnce();
  });
});
