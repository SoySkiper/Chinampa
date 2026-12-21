import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LayoutModel } from '../model/layout-model.js';
import { applyCommand } from '../model/commands.js';
import { EMPTY_LAYOUT, findGroup, findPanel, findWindow } from '../model/layout.js';
import { rootBranch } from '../model/testing.js';
import { computeLayout } from './geometry.js';
import { Grid } from './grid.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').Orientation} Orientation */
/** @typedef {import('../model/serialize.js').BranchInput} BranchInput */
/** @typedef {import('../model/serialize.js').GroupInput} GroupInput */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./geometry.js').GroupLimits} GroupLimits */
/** @typedef {ReturnType<typeof createView>} TestView */

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * @param {string} id
 * @returns {GroupInput}
 */
const group = (id) => ({ type: 'group', id, panels: [{ id: `panel-${id}` }] });

/**
 * @param {string} id
 * @param {Orientation} orientation
 * @param {(GroupInput | BranchInput)[]} children
 * @param {number[]} [sizes]
 * @returns {BranchInput}
 */
const branch = (id, orientation, children, sizes) => ({ type: 'branch', id, orientation, children, sizes });

/**
 * `H[a V[b c]]`. En 800 × 600, `a` mide 240 de ancho y `b` 400 de alto.
 *
 * @returns {LayoutInput}
 */
const threePanes = () => ({
  version: 1,
  root: branch(
    'root',
    'horizontal',
    [group('a'), branch('col', 'vertical', [group('b'), group('c')], [400, 200])],
    [240, 560],
  ),
});

/**
 * @param {Document} ownerDocument
 * @param {GroupLimits} [limits]
 */
function createView(ownerDocument, limits = {}) {
  return {
    element: ownerDocument.createElement('div'),
    ...limits,
    update: vi.fn(),
    layout: vi.fn(),
    dispose: vi.fn(),
  };
}

/**
 * @param {Object} [options]
 * @param {LayoutInput | null} [options.layout] `null` para un modelo vacío.
 * @param {Record<string, GroupLimits>} [options.limits] Límites por id de grupo.
 * @param {boolean} [options.locked]
 * @param {string} [options.sashLabel]
 * @param {(state: LayoutState) => LayoutNode | null} [options.getRoot]
 * @param {(state: LayoutState) => string | null} [options.getMaximized]
 * @param {[number, number] | null} [options.size] `null` para no llamar a `layout`.
 */
function setup({
  layout = threePanes(),
  limits = {},
  locked,
  sashLabel,
  getRoot,
  getMaximized,
  size = [800, 600],
} = {}) {
  const model = layout ? new LayoutModel({ layout }) : new LayoutModel();
  /** @type {Map<string, TestView>} */
  const views = new Map();
  const createGroupView = vi.fn((/** @type {GroupNode} */ node) => {
    const created = createView(document, limits[node.id]);
    views.set(node.id, created);
    return created;
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const grid = new Grid(container, { model, createGroupView, locked, sashLabel, getRoot, getMaximized });
  if (size) grid.layout(size[0], size[1]);

  /** @param {string} id */
  const view = (id) => {
    const found = views.get(id);
    if (!found) throw new Error(`No se ha creado la vista del grupo "${id}"`);
    return found;
  };
  return { model, grid, container, createGroupView, view };
}

/**
 * @param {Grid} grid
 * @param {string} id
 */
function cell(grid, id) {
  const element = grid.element.querySelector(`.dock-grid-cell[data-group-id="${id}"]`);
  if (!(element instanceof HTMLElement)) throw new Error(`No hay celda para el grupo "${id}"`);
  return element;
}

/** @param {Grid} grid */
const cellIds = (grid) =>
  [...grid.element.querySelectorAll('.dock-grid-cell')].map((element) => element.getAttribute('data-group-id'));

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

/**
 * El único sash de esa orientación.
 *
 * @param {Grid} grid
 * @param {Orientation} orientation
 */
function sashOf(grid, orientation) {
  const found = grid.element.querySelectorAll(`.dock-sash-${orientation}`);
  const [element] = found;
  if (found.length !== 1 || !(element instanceof HTMLElement)) {
    throw new Error(`Se esperaba un sash ${orientation} y hay ${found.length}`);
  }
  return element;
}

/**
 * @param {HTMLElement} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
}

/**
 * Pulsa el sash en `from` y lo lleva a `to`, en los dos ejes a la vez.
 *
 * @param {HTMLElement} sash
 * @param {number} from
 * @param {number} to
 * @param {{ release?: boolean }} [options]
 */
function drag(sash, from, to, { release = true } = {}) {
  pointer(sash, 'pointerdown', { clientX: from, clientY: from });
  pointer(sash, 'pointermove', { clientX: to, clientY: to });
  if (release) pointer(sash, 'pointerup', { clientX: to, clientY: to });
}

describe('estructura', () => {
  it('crea su elemento dentro del contenedor', () => {
    const { grid, container } = setup();

    expect(grid.element.className).toBe('dock-grid');
    expect(grid.element.parentElement).toBe(container);
  });

  it('crea una celda por grupo, con la vista dentro', () => {
    const { grid, view, createGroupView } = setup();

    expect(cellIds(grid)).toEqual(['a', 'b', 'c']);
    expect(view('b').element.parentElement).toBe(cell(grid, 'b'));
    expect(createGroupView).toHaveBeenCalledTimes(3);
    expect(createGroupView.mock.calls[0][0].id).toBe('a');
  });

  it('usa el documento del contenedor, no el global', () => {
    const other = document.implementation.createHTMLDocument('popout');
    const container = other.body.appendChild(other.createElement('div'));
    const model = new LayoutModel({ layout: threePanes() });

    const grid = new Grid(container, { model, createGroupView: () => createView(other) });
    grid.layout(800, 600);

    const created = [grid.element, ...grid.element.querySelectorAll('.dock-grid-cell, .dock-sash')];
    expect(created).toHaveLength(6);
    expect(created.every((element) => element.ownerDocument === other)).toBe(true);
  });

  it('hasta el primer layout no coloca nada ni crea sashes', () => {
    const { grid, view } = setup({ size: null });

    expect(cell(grid, 'a').style.width).toBe('');
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(0);
    expect(view('a').layout).not.toHaveBeenCalled();
  });

  it('con un modelo vacío no pinta nada, y pinta el layout cuando llega', () => {
    const { grid, model } = setup({ layout: null });
    expect(grid.element.childElementCount).toBe(0);

    model.fromJSON(threePanes());

    expect(cellIds(grid)).toEqual(['a', 'b', 'c']);
    expect(box(cell(grid, 'c'))).toEqual([240, 400, 560, 200]);
  });
});

describe('colocación', () => {
  it('da a cada grupo el hueco que le toca', () => {
    const { grid } = setup();

    expect(box(cell(grid, 'a'))).toEqual([0, 0, 240, 600]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 400]);
    expect(box(cell(grid, 'c'))).toEqual([240, 400, 560, 200]);
  });

  it('avisa a cada vista del tamaño de su hueco', () => {
    const { view } = setup();

    expect(view('a').layout.mock.calls).toEqual([[240, 600]]);
    expect(view('c').layout.mock.calls).toEqual([[560, 200]]);
  });

  it('solo avisa a las vistas cuyo tamaño cambia', () => {
    const { grid, model, view } = setup();

    grid.layout(800, 600);
    model.dispatch({ type: 'setSizes', branchId: 'col', sizes: [300, 300] });

    expect(view('a').layout).toHaveBeenCalledTimes(1);
    expect(view('b').layout.mock.calls).toEqual([
      [560, 400],
      [560, 300],
    ]);
  });

  it('al cambiar de tamaño mantiene las proporciones y no toca el modelo', () => {
    const { grid, model } = setup();
    const before = model.state;

    grid.layout(400, 300);

    expect(box(cell(grid, 'a'))).toEqual([0, 0, 120, 300]);
    expect(box(cell(grid, 'b'))).toEqual([120, 0, 280, 200]);
    expect(box(cell(grid, 'c'))).toEqual([120, 200, 280, 100]);
    expect(model.state).toBe(before);
  });

  it('respeta los límites de las vistas', () => {
    const { grid } = setup({ limits: { a: { minimumWidth: 300 }, c: { maximumHeight: 50 } } });

    expect(box(cell(grid, 'a'))).toEqual([0, 0, 300, 600]);
    expect(box(cell(grid, 'b'))).toEqual([300, 0, 500, 550]);
    expect(box(cell(grid, 'c'))).toEqual([300, 550, 500, 50]);
  });

  it('lee los límites en cada cálculo, por si han cambiado', () => {
    let minimumWidth = 0;
    const model = new LayoutModel({ layout: { version: 1, root: branch('root', 'horizontal', [group('a'), group('b')]) } });
    const grid = new Grid(document.body, {
      model,
      createGroupView: (node) =>
        node.id === 'a'
          ? {
              element: document.createElement('div'),
              get minimumWidth() {
                return minimumWidth;
              },
            }
          : createView(document),
    });
    grid.layout(800, 600);
    expect(box(cell(grid, 'a'))[2]).toBe(400);

    minimumWidth = 500;
    grid.layout(800, 600);

    expect(box(cell(grid, 'a'))[2]).toBe(500);
  });
});

describe('cambios del modelo', () => {
  it('crea la vista de un grupo nuevo y deja las demás como estaban', () => {
    const { grid, model, view, createGroupView } = setup();
    const a = cell(grid, 'a');

    model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'a', position: 'right' } });

    const added = /** @type {GroupNode} */ (findPanel(model.state, 'x')?.group);
    expect(createGroupView).toHaveBeenCalledTimes(4);
    expect(createGroupView).toHaveBeenLastCalledWith(added);
    expect(cell(grid, 'a')).toBe(a);
    expect(box(a)).toEqual([0, 0, 120, 600]);
    expect(box(cell(grid, added.id))).toEqual([120, 0, 120, 600]);
    expect(view(added.id).layout.mock.calls).toEqual([[120, 600]]);
  });

  it('retira la celda de un grupo que desaparece y destruye su vista', () => {
    const { grid, model, view } = setup();

    model.dispatch({ type: 'removeGroup', groupId: 'c' });

    expect(cellIds(grid)).toEqual(['a', 'b']);
    expect(view('c').dispose).toHaveBeenCalledTimes(1);
    expect(view('c').element.isConnected).toBe(false);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 600]);
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(1);
  });

  it('avisa a la vista cuando cambia su grupo, y solo a ella', () => {
    const { model, view } = setup();

    model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'b' } });

    expect(view('b').update.mock.calls).toEqual([[findGroup(model.state, 'b')]]);
    expect(view('a').update).not.toHaveBeenCalled();
    expect(view('c').update).not.toHaveBeenCalled();
  });

  it('mover un grupo recoloca su celda sin sacarla del DOM', () => {
    const { grid, model, view, createGroupView } = setup();
    const a = cell(grid, 'a');
    const observer = new MutationObserver(() => {});
    observer.observe(grid.element, { childList: true });

    model.dispatch({ type: 'moveGroup', groupId: 'a', target: { groupId: 'c', position: 'bottom' } });

    const moved = observer
      .takeRecords()
      .flatMap((record) => [...record.addedNodes, ...record.removedNodes])
      .filter((node) => node instanceof HTMLElement && node.classList.contains('dock-grid-cell'));
    observer.disconnect();
    expect(moved).toEqual([]);
    expect(cell(grid, 'a')).toBe(a);
    expect(view('a').element.parentElement).toBe(a);
    expect(createGroupView).toHaveBeenCalledTimes(3);
    expect(view('a').dispose).not.toHaveBeenCalled();

    // `a` ha pasado de ser la columna izquierda a estar debajo de `c`.
    const [left, top, width, height] = box(a);
    const c = box(cell(grid, 'c'));
    expect([left, width, top + height]).toEqual([0, 800, 600]);
    expect(c[1] + c[3]).toBe(top);
  });

  it('al cargar un layout conserva las celdas de los grupos que mantienen su id', () => {
    const { grid, model, view } = setup();
    const a = cell(grid, 'a');

    model.fromJSON({ version: 1, root: branch('root', 'vertical', [group('c'), group('a')]) });

    expect(cellIds(grid)).toEqual(['a', 'c']);
    expect(cell(grid, 'a')).toBe(a);
    expect(box(a)).toEqual([0, 300, 800, 300]);
    expect(view('a').update).toHaveBeenCalledTimes(1);
    expect(view('b').dispose).toHaveBeenCalledTimes(1);
  });

  it('pinta también el cambio que una vista despacha a mitad de un render', () => {
    const model = new LayoutModel({ layout: threePanes() });
    let pending = true;
    const grid = new Grid(document.body, {
      model,
      createGroupView: () => ({
        element: document.createElement('div'),
        layout: () => {
          if (!pending) return;
          pending = false;
          model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'a', position: 'right' } });
        },
      }),
    });

    grid.layout(800, 600);

    const root = /** @type {NonNullable<typeof model.state.root>} */ (model.state.root);
    const expected = computeLayout(root, 800, 600, () => ({}));
    expect(expected.groups.size).toBe(4);
    for (const [id, rect] of expected.groups) {
      expect(box(cell(grid, id)), id).toEqual([rect.x, rect.y, rect.width, rect.height]);
    }
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(3);
  });
});

describe('onDidRender', () => {
  it('avisa después de cada pintado, con el estado y el rectángulo de cada grupo', () => {
    const { grid, model } = setup();
    const renders = vi.fn();
    grid.onDidRender(renders);

    model.dispatch({ type: 'removeGroup', groupId: 'c' });

    expect(renders).toHaveBeenCalledTimes(1);
    const [{ state, layout }] = renders.mock.calls[0];
    expect(state).toBe(model.state);
    expect(Object.fromEntries(layout.groups)).toEqual({
      a: { x: 0, y: 0, width: 240, height: 600 },
      b: { x: 240, y: 0, width: 560, height: 600 },
    });
  });

  it('avisa cuando las celdas ya están colocadas', () => {
    const { grid } = setup();
    /** @type {number[][]} */
    const seen = [];
    grid.onDidRender(() => seen.push(box(cell(grid, 'a'))));

    grid.layout(400, 300);

    expect(seen).toEqual([[0, 0, 120, 300]]);
  });

  it('hasta el primer layout avisa sin rectángulos', () => {
    const { grid, model } = setup({ size: null });
    const renders = vi.fn();
    grid.onDidRender(renders);

    model.dispatch({ type: 'setActiveGroup', groupId: 'c' });

    expect(renders).toHaveBeenCalledTimes(1);
    expect(renders.mock.calls[0][0]).toEqual({ state: model.state, layout: null, width: 0, height: 0 });
  });

  it('avisa con el tamaño del grid', () => {
    const { grid } = setup();
    const renders = vi.fn();
    grid.onDidRender(renders);

    grid.layout(400, 300);

    expect(renders.mock.calls[0][0]).toMatchObject({ width: 400, height: 300 });
  });

  it('si quien escucha despacha un comando, recibe después el pintado de ese cambio', () => {
    const { grid, model } = setup();
    /** @type {(string | null)[]} */
    const focused = [];
    grid.onDidRender(({ state }) => {
      focused.push(state.activeGroupId);
      if (state.activeGroupId === 'b') model.dispatch({ type: 'setActiveGroup', groupId: 'c' });
    });

    model.dispatch({ type: 'setActiveGroup', groupId: 'b' });

    expect(focused).toEqual(['b', 'c']);
    expect(cell(grid, 'c').classList.contains('dock-grid-cell-active')).toBe(true);
  });

  it('después de dispose no avisa', () => {
    const { grid, model } = setup();
    const renders = vi.fn();
    grid.onDidRender(renders);

    grid.dispose();
    model.dispatch({ type: 'setActiveGroup', groupId: 'c' });

    expect(renders).not.toHaveBeenCalled();
  });
});

describe('layoutOf', () => {
  it('calcula la geometría de otro estado con el tamaño actual, sin pintarlo', () => {
    const { grid, model } = setup();
    const before = box(cell(grid, 'a'));
    const moved = applyCommand(model.state, { type: 'moveGroup', groupId: 'a', target: { position: 'bottom' } });

    const layout = grid.layoutOf(moved);

    // `V[b c a]` con pesos 400, 200 y 300, que es la media de los otros dos.
    expect(layout?.groups.get('a')).toEqual({ x: 0, y: 400, width: 800, height: 200 });
    expect(layout?.groups.get('b')).toMatchObject({ x: 0, y: 0, width: 800 });
    expect(box(cell(grid, 'a'))).toEqual(before);
    expect(cellIds(grid)).toEqual(['a', 'b', 'c']);
  });

  it('respeta los límites de los grupos que ya tienen vista', () => {
    const { grid, model } = setup({ limits: { a: { minimumWidth: 500 } } });
    const state = applyCommand(model.state, { type: 'setSizes', branchId: 'root', sizes: [100, 700] });

    expect(grid.layoutOf(state)?.groups.get('a')?.width).toBe(500);
  });

  it('un grupo que aún no existe se calcula sin límites', () => {
    const { grid, model } = setup();
    const state = applyCommand(model.state, {
      type: 'addPanel',
      panel: { id: 'nuevo' },
      target: { groupId: 'a', position: 'left' },
    });

    expect(grid.layoutOf(state)?.groups.get(/** @type {string} */ (state.activeGroupId))).toEqual({
      x: 0,
      y: 0,
      width: 120,
      height: 600,
    });
  });

  it('es null mientras el grid no tiene tamaño y con un estado vacío', () => {
    const { grid, model } = setup({ size: null });
    expect(grid.layoutOf(model.state)).toBeNull();

    grid.layout(800, 600);
    expect(grid.layoutOf(model.state)).not.toBeNull();
    expect(grid.layoutOf(EMPTY_LAYOUT)).toBeNull();
  });
});

describe('maximumSize', () => {
  it('sale de los máximos de los grupos, y es infinito donde alguno no lo tiene', () => {
    const { grid } = setup({
      limits: {
        a: { maximumWidth: 300, maximumHeight: 500 },
        b: { maximumWidth: 150, maximumHeight: 200 },
        c: { maximumWidth: 250 },
      },
    });

    // `H[a V[b c]]`: de ancho, `a` más el menor de `b` y `c`; de alto, `c` no tiene máximo.
    expect(grid.maximumSize).toEqual({ width: 450, height: 500 });
    expect(setup().grid.maximumSize).toEqual({ width: Infinity, height: Infinity });
    expect(setup({ layout: null }).grid.maximumSize).toEqual({ width: Infinity, height: Infinity });
  });
});

describe('minimumSize', () => {
  it('sale de los mínimos de los grupos y de cómo los reparte el árbol', () => {
    const { grid } = setup({
      limits: {
        a: { minimumWidth: 100, minimumHeight: 50 },
        b: { minimumWidth: 200, minimumHeight: 80 },
        c: { minimumWidth: 150, minimumHeight: 60 },
      },
    });

    // `H[a V[b c]]`: de ancho, `a` más el mayor de `b` y `c`; de alto, el mayor de `a` y `b` más `c`.
    expect(grid.minimumSize).toEqual({ width: 300, height: 140 });
  });

  it('es cero si los grupos no piden mínimo y con un layout vacío', () => {
    expect(setup().grid.minimumSize).toEqual({ width: 0, height: 0 });
    expect(setup({ layout: null }).grid.minimumSize).toEqual({ width: 0, height: 0 });
  });
});

describe('getRoot', () => {
  /**
   * `H[a b]` y, en la ventana `w1`, `V[c d]` con `c` de 100 de alto.
   *
   * @returns {LayoutInput}
   */
  const withWindow = () => ({
    version: 1,
    root: branch('root', 'horizontal', [group('a'), group('b')]),
    windows: [{ id: 'w1', root: branch('col', 'vertical', [group('c'), group('d')], [100, 200]) }],
  });

  /** @param {LayoutState} state */
  const windowRoot = (state) => findWindow(state, 'w1')?.root ?? null;

  it('sin él, el grid pinta el árbol principal y nada de las ventanas', () => {
    const { grid, model } = setup({ layout: withWindow() });

    expect(cellIds(grid)).toEqual(['a', 'b']);
    expect(grid.layoutOf(model.state)?.groups.has('c')).toBe(false);
  });

  it('con él, pinta el árbol que le indique', () => {
    const { grid, model } = setup({ layout: withWindow(), getRoot: windowRoot, size: [300, 300] });

    expect(cellIds(grid)).toEqual(['c', 'd']);
    expect(box(cell(grid, 'c'))).toEqual([0, 0, 300, 100]);
    expect(box(cell(grid, 'd'))).toEqual([0, 100, 300, 200]);
    expect([...(grid.layoutOf(model.state)?.groups.keys() ?? [])]).toEqual(['c', 'd']);
  });

  it('retira la vista del grupo que sale de su árbol y crea la del que entra', () => {
    const { grid, model, view } = setup({ layout: withWindow(), getRoot: windowRoot, size: [300, 300] });

    model.dispatch({ type: 'moveGroup', groupId: 'c', target: { groupId: 'a', position: 'left' } });

    expect(cellIds(grid)).toEqual(['d']);
    expect(view('c').dispose).toHaveBeenCalledTimes(1);
    expect(box(cell(grid, 'd'))).toEqual([0, 0, 300, 300]);

    model.dispatch({ type: 'moveGroup', groupId: 'b', target: { groupId: 'd', position: 'right' } });

    expect(cellIds(grid)).toEqual(['d', 'b']);
    expect(box(cell(grid, 'b'))).toEqual([150, 0, 150, 300]);
  });

  it('cuando su árbol desaparece, no pinta nada', () => {
    const { grid, model } = setup({ layout: withWindow(), getRoot: windowRoot, size: [300, 300] });
    const listener = vi.fn();
    grid.onDidRender(listener);

    model.dispatch({ type: 'removeGroup', groupId: 'c' });
    model.dispatch({ type: 'removeGroup', groupId: 'd' });

    expect(cellIds(grid)).toEqual([]);
    expect(grid.element.querySelector('.dock-sash')).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ layout: null }));
  });
});

describe('sashes', () => {
  it('pone un sash en cada frontera, con su orientación', () => {
    const { grid } = setup();

    const horizontal = sashOf(grid, 'horizontal');
    const vertical = sashOf(grid, 'vertical');

    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(2);
    expect([horizontal.style.left, horizontal.style.top, horizontal.style.height]).toEqual(['240px', '0px', '600px']);
    expect(horizontal.style.width).toBe('');
    expect([vertical.style.left, vertical.style.top, vertical.style.width]).toEqual(['240px', '400px', '560px']);
    expect(vertical.style.height).toBe('');
  });

  it('arrastrar un sash cambia los pesos del modelo por los píxeles exactos', () => {
    const { grid, model } = setup();

    drag(sashOf(grid, 'horizontal'), 240, 300);

    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
    expect(box(cell(grid, 'a'))).toEqual([0, 0, 300, 600]);
    expect(box(cell(grid, 'b'))).toEqual([300, 0, 500, 400]);
    expect(sashOf(grid, 'horizontal').style.left).toBe('300px');
  });

  it('todos los cambios de un arrastre llevan el mismo gesto, y los del siguiente, otro', () => {
    const { grid, model } = setup();
    /** @type {(number | undefined)[]} */
    const gestures = [];
    model.onDidChange((change) => gestures.push(change.gesture));
    const sash = sashOf(grid, 'horizontal');

    pointer(sash, 'pointerdown', { clientX: 240 });
    pointer(sash, 'pointermove', { clientX: 260 });
    pointer(sash, 'pointermove', { clientX: 300 });
    pointer(sash, 'pointerup', { clientX: 300 });
    drag(sashOf(grid, 'horizontal'), 300, 320);

    expect(gestures).toHaveLength(3);
    expect(gestures[0]).toEqual(expect.any(Number));
    expect(gestures[1]).toBe(gestures[0]);
    expect(gestures[2]).toEqual(expect.any(Number));
    expect(gestures[2]).not.toBe(gestures[0]);
  });

  it('el sash de una rama anidada reparte solo esa rama', () => {
    const { grid, model } = setup();

    drag(sashOf(grid, 'vertical'), 400, 350);

    expect(findBranchSizes(model, 'col')).toEqual([350, 250]);
    expect(rootBranch(model.state).sizes).toEqual([240, 560]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 350]);
    expect(box(cell(grid, 'c'))).toEqual([240, 350, 560, 250]);
  });

  it('el sash sigue siendo el mismo elemento durante el arrastre', () => {
    const { grid } = setup();
    const sash = sashOf(grid, 'horizontal');

    drag(sash, 240, 300, { release: false });

    expect(sashOf(grid, 'horizontal')).toBe(sash);
    expect(sash.classList.contains('dock-sash-active')).toBe(true);
  });

  it('volver al punto de partida restaura el reparto exacto', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');

    drag(sash, 240, 517, { release: false });
    pointer(sash, 'pointermove', { clientX: 240 });

    expect(rootBranch(model.state).sizes).toEqual([240, 560]);
  });

  it('no pasa del mínimo de un grupo', () => {
    const { grid, model } = setup({ limits: { a: { minimumWidth: 200 } } });

    drag(sashOf(grid, 'horizontal'), 240, 0);

    expect(rootBranch(model.state).sizes).toEqual([200, 600]);
  });

  it('no pasa del mínimo de un grupo anidado al otro lado', () => {
    const { grid, model } = setup({ limits: { c: { minimumWidth: 500 } } });

    drag(sashOf(grid, 'horizontal'), 240, 700);

    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
  });

  it('un arrastre que no mueve nada no cambia el modelo', () => {
    const { grid, model } = setup({
      layout: { version: 1, root: branch('root', 'horizontal', [group('a'), group('b')], [1, 3]) },
    });

    drag(sashOf(grid, 'horizontal'), 200, 200);

    expect(rootBranch(model.state).sizes).toEqual([1, 3]);
  });

  it('un sash sin recorrido queda deshabilitado', () => {
    const { grid } = setup({ limits: { a: { minimumWidth: 240, maximumWidth: 240 } } });

    expect(sashOf(grid, 'horizontal').classList.contains('dock-sash-disabled')).toBe(true);
    expect(sashOf(grid, 'vertical').classList.contains('dock-sash-disabled')).toBe(false);
  });

  it('un cambio en los hijos de la rama cancela el arrastre', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');
    drag(sash, 240, 300, { release: false });

    // La rama raíz pasa a tener tres hijos; el sash entre `a` y la columna sigue ahí.
    model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { position: 'right' } });
    const sizes = rootBranch(model.state).sizes;
    pointer(sash, 'pointermove', { clientX: 400 });

    expect(sash.isConnected).toBe(true);
    expect(sash.classList.contains('dock-sash-active')).toBe(false);
    expect(rootBranch(model.state).sizes).toBe(sizes);
  });

  it('retira el sash de una frontera que desaparece, aunque se esté arrastrando', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'vertical');
    drag(sash, 400, 350, { release: false });

    model.dispatch({ type: 'removeGroup', groupId: 'c' });
    const before = model.state;
    pointer(sash, 'pointermove', { clientY: 100 });

    expect(sash.isConnected).toBe(false);
    expect(model.state).toBe(before);
  });

  it('un cambio de tamaño del grid cancela el arrastre', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');
    pointer(sash, 'pointerdown', { clientX: 240 });
    const before = model.state;

    grid.layout(400, 300);
    pointer(sash, 'pointermove', { clientX: 300 });

    expect(sash.classList.contains('dock-sash-active')).toBe(false);
    expect(model.state).toBe(before);
  });

  it('si un layout cargado cambia la orientación de la rama, cambia el sash', () => {
    const { grid, model } = setup({
      layout: { version: 1, root: branch('root', 'horizontal', [group('a'), group('b')]) },
    });

    model.fromJSON({ version: 1, root: branch('root', 'vertical', [group('a'), group('b')]) });

    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(1);
    const sash = sashOf(grid, 'vertical');
    expect([sash.style.left, sash.style.top, sash.style.width]).toEqual(['0px', '300px', '800px']);
  });
});

describe('bloqueo', () => {
  it('con locked no se puede arrastrar ningún sash', () => {
    const { grid, model } = setup({ locked: true });
    const before = model.state;

    drag(sashOf(grid, 'horizontal'), 240, 300);

    expect(grid.locked).toBe(true);
    expect(grid.element.classList.contains('dock-grid-locked')).toBe(true);
    expect(sashOf(grid, 'horizontal').classList.contains('dock-sash-disabled')).toBe(true);
    expect(sashOf(grid, 'vertical').classList.contains('dock-sash-disabled')).toBe(true);
    expect(model.state).toBe(before);
  });

  it('se puede desbloquear', () => {
    const { grid, model } = setup({ locked: true });

    grid.locked = false;
    drag(sashOf(grid, 'horizontal'), 240, 300);

    expect(grid.element.classList.contains('dock-grid-locked')).toBe(false);
    expect(sashOf(grid, 'horizontal').classList.contains('dock-sash-disabled')).toBe(false);
    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
  });

  it('bloquear a mitad de un arrastre lo termina', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');
    drag(sash, 240, 300, { release: false });

    grid.locked = true;
    pointer(sash, 'pointermove', { clientX: 500 });

    expect(sash.classList.contains('dock-sash-active')).toBe(false);
    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
  });
});

describe('foco', () => {
  it('marca la celda del grupo que tiene el foco', () => {
    const { grid, model } = setup();
    expect(cell(grid, 'a').classList.contains('dock-grid-cell-active')).toBe(true);

    model.dispatch({ type: 'setActiveGroup', groupId: 'c' });

    expect(cell(grid, 'a').classList.contains('dock-grid-cell-active')).toBe(false);
    expect(cell(grid, 'c').classList.contains('dock-grid-cell-active')).toBe(true);
  });

  it('cambiar el foco no avisa a las vistas', () => {
    const { model, view } = setup();

    model.dispatch({ type: 'setActiveGroup', groupId: 'c' });

    expect(view('a').update).not.toHaveBeenCalled();
    expect(view('c').update).not.toHaveBeenCalled();
    expect(view('c').layout).toHaveBeenCalledTimes(1);
  });

  it('pulsar dentro de un grupo le da el foco, aunque su contenido detenga el evento', () => {
    const { grid, model, view } = setup();
    const content = view('c').element.appendChild(document.createElement('button'));
    content.addEventListener('pointerdown', (event) => event.stopPropagation());

    pointer(content, 'pointerdown');

    expect(model.state.activeGroupId).toBe('c');
    expect(cell(grid, 'c').classList.contains('dock-grid-cell-active')).toBe(true);
  });

  it('llevar el foco del teclado a un grupo también', () => {
    const { model, view } = setup();
    const content = view('b').element.appendChild(document.createElement('button'));

    content.focus();

    expect(model.state.activeGroupId).toBe('b');
  });
});

describe('dispose', () => {
  it('quita el grid del DOM y destruye las vistas', () => {
    const { grid, view, container } = setup();

    grid.dispose();
    grid.dispose();

    expect(container.childElementCount).toBe(0);
    for (const id of ['a', 'b', 'c']) expect(view(id).dispose).toHaveBeenCalledTimes(1);
  });

  it('deja de reflejar el modelo', () => {
    const { grid, model, view, createGroupView } = setup();
    grid.dispose();

    model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'a', position: 'right' } });
    grid.layout(400, 300);

    expect(createGroupView).toHaveBeenCalledTimes(3);
    expect(view('a').layout).toHaveBeenCalledTimes(1);
    expect(view('a').update).not.toHaveBeenCalled();
  });
});

/**
 * @param {LayoutModel} model
 * @param {string} id
 */
function findBranchSizes(model, id) {
  const { root } = model.state;
  const found = root?.type === 'branch' ? root.children.find((child) => child.id === id) : undefined;
  if (found?.type !== 'branch') throw new Error(`No hay ninguna rama "${id}" bajo la raíz`);
  return found.sizes;
}

describe('grupo maximizado', () => {
  /**
   * `H[a b]` y, en la ventana `w1`, `V[c d]` con `c` de 100 de alto.
   *
   * @returns {LayoutInput}
   */
  const withWindow = () => ({
    version: 1,
    root: branch('root', 'horizontal', [group('a'), group('b')]),
    windows: [{ id: 'w1', root: branch('col', 'vertical', [group('c'), group('d')], [100, 200]) }],
  });

  /** @param {LayoutState} state */
  const windowRoot = (state) => findWindow(state, 'w1')?.root ?? null;

  /** @param {Grid} grid */
  const hiddenIds = (grid) =>
    [...grid.element.querySelectorAll('.dock-grid-cell-hidden')].map((element) => element.getAttribute('data-group-id'));

  /** @param {Grid} grid */
  const maximizedIds = (grid) =>
    [...grid.element.querySelectorAll('.dock-grid-cell-maximized')].map((element) =>
      element.getAttribute('data-group-id'),
    );

  it('le da todo el sitio y oculta los demás, sin quitarlos', () => {
    const { grid, model } = setup();

    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    expect(box(cell(grid, 'b'))).toEqual([0, 0, 800, 600]);
    expect(maximizedIds(grid)).toEqual(['b']);
    expect(hiddenIds(grid)).toEqual(['a', 'c']);
    expect(cellIds(grid)).toEqual(['a', 'b', 'c']);
    // Los ocultos se quedan con las medidas que tenían.
    expect(box(cell(grid, 'a'))).toEqual([0, 0, 240, 600]);
    expect(box(cell(grid, 'c'))).toEqual([240, 400, 560, 200]);
  });

  it('no deja ningún sash mientras dura', () => {
    const { grid, model } = setup();
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(2);

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(0);

    model.dispatch({ type: 'restoreGroup' });
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(2);
  });

  it('al restaurarlo, cada grupo vuelve a verse en su sitio', () => {
    const { grid, model } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    model.dispatch({ type: 'restoreGroup' });

    expect(maximizedIds(grid)).toEqual([]);
    expect(hiddenIds(grid)).toEqual([]);
    expect(box(cell(grid, 'a'))).toEqual([0, 0, 240, 600]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 400]);
    expect(box(cell(grid, 'c'))).toEqual([240, 400, 560, 200]);
  });

  it('también vuelve cuando el foco pasa a otro grupo', () => {
    const { grid, model } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    model.dispatch({ type: 'setActiveGroup', groupId: 'a' });

    expect(maximizedIds(grid)).toEqual([]);
    expect(hiddenIds(grid)).toEqual([]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 400]);
  });

  it('avisa a la vista del maximizado de su tamaño nuevo, y a las ocultas no', () => {
    const { model, view } = setup();
    view('a').layout.mockClear();
    view('b').layout.mockClear();

    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    expect(view('b').layout).toHaveBeenCalledTimes(1);
    expect(view('b').layout).toHaveBeenLastCalledWith(800, 600);
    expect(view('a').layout).not.toHaveBeenCalled();

    model.dispatch({ type: 'restoreGroup' });

    expect(view('b').layout).toHaveBeenLastCalledWith(560, 400);
    expect(view('a').layout).not.toHaveBeenCalled();
  });

  it('sigue el tamaño del grid', () => {
    const { grid, model } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    grid.layout(400, 300);

    expect(box(cell(grid, 'c'))).toEqual([0, 0, 400, 300]);
  });

  it('en el pintado solo cuenta el grupo maximizado', () => {
    const { grid, model } = setup();
    const renders = vi.fn();
    grid.onDidRender(renders);

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

    const [{ layout }] = renders.mock.calls[0];
    expect(Object.fromEntries(layout.groups)).toEqual({ a: { x: 0, y: 0, width: 800, height: 600 } });
    expect(layout.sashes).toEqual([]);
    expect(layout.branches).toEqual([]);
  });

  it('un layout que se carga con un grupo maximizado ya se pinta así', () => {
    const { grid } = setup({ layout: { ...threePanes(), maximizedGroupId: 'c' } });

    expect(box(cell(grid, 'c'))).toEqual([0, 0, 800, 600]);
    expect(hiddenIds(grid)).toEqual(['a', 'b']);
    expect(grid.element.querySelector('.dock-sash')).toBeNull();
  });

  it('un grupo que llega mientras hay otro maximizado nace oculto', () => {
    const { grid, model } = setup();
    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

    model.dispatch({
      type: 'addPanel',
      panel: { id: 'nuevo' },
      target: { groupId: 'b', position: 'right' },
      activate: false,
    });
    const created = /** @type {string} */ (findPanel(model.state, 'nuevo')?.group.id);

    expect(model.state.maximizedGroupId).toBe('a');
    expect(cell(grid, created).classList.contains('dock-grid-cell-hidden')).toBe(true);

    model.dispatch({ type: 'restoreGroup' });

    expect(cell(grid, created).classList.contains('dock-grid-cell-hidden')).toBe(false);
    expect(box(cell(grid, created))).toEqual([520, 0, 280, 400]);
  });

  it('`layoutOf` calcula un estado con un grupo maximizado sin pintarlo', () => {
    const { grid, model } = setup();
    const state = applyCommand(model.state, { type: 'maximizeGroup', groupId: 'b' });

    const layout = grid.layoutOf(state);

    expect(Object.fromEntries(layout?.groups ?? [])).toEqual({ b: { x: 0, y: 0, width: 800, height: 600 } });
    expect(hiddenIds(grid)).toEqual([]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 400]);
  });

  it('el grid de otro árbol oculta todos sus grupos', () => {
    const { grid, model } = setup({ layout: withWindow() });

    model.dispatch({ type: 'maximizeGroup', groupId: 'c' });

    expect(hiddenIds(grid)).toEqual(['a', 'b']);
    expect(maximizedIds(grid)).toEqual([]);
    expect(grid.layoutOf(model.state)?.groups.size).toBe(0);
    expect(grid.element.querySelector('.dock-sash')).toBeNull();
  });

  it('el de una ventana le da al suyo todo el marco', () => {
    const { grid, model } = setup({ layout: withWindow(), getRoot: windowRoot, size: [300, 300] });

    model.dispatch({ type: 'maximizeGroup', groupId: 'd' });

    expect(box(cell(grid, 'd'))).toEqual([0, 0, 300, 300]);
    expect(hiddenIds(grid)).toEqual(['c']);

    // El marco crece hasta ocupar el dock, y el grupo con él.
    grid.layout(800, 600);

    expect(box(cell(grid, 'd'))).toEqual([0, 0, 800, 600]);
  });

  it('no cambia el tamaño mínimo del grid', () => {
    const { grid, model } = setup({
      limits: { a: { minimumWidth: 100 }, b: { minimumWidth: 200 }, c: { minimumWidth: 150 } },
    });
    const before = grid.minimumSize;

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });

    expect(grid.minimumSize).toEqual(before);
  });

  it('cancela el sash que se estaba arrastrando', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');
    drag(sash, 240, 300, { release: false });
    const sizes = /** @type {{ sizes: readonly number[] }} */ (model.state.root).sizes;

    model.dispatch({ type: 'maximizeGroup', groupId: 'a' });
    pointer(sash, 'pointermove', { clientX: 500, clientY: 500 });
    pointer(sash, 'pointerup', { clientX: 500, clientY: 500 });

    expect(/** @type {{ sizes: readonly number[] }} */ (model.state.root).sizes).toBe(sizes);
  });
});

/**
 * @param {HTMLElement} target
 * @param {string} key
 */
function keydown(target, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('sashes con el teclado', () => {
  it('cada sash admite el foco y dice dónde está dentro de su recorrido', () => {
    const { grid } = setup();

    // `a` mide 240 de 800, y nada limita el recorrido.
    expect(sashOf(grid, 'horizontal').hasAttribute('tabindex')).toBe(true);
    expect(sashOf(grid, 'horizontal').getAttribute('aria-valuenow')).toBe('30');
    // `b` mide 400 de 600.
    expect(sashOf(grid, 'vertical').hasAttribute('tabindex')).toBe(true);
    expect(sashOf(grid, 'vertical').getAttribute('aria-valuenow')).toBe('67');
  });

  it('entre todos son una sola parada del tabulador: el primero en el orden en que se leen', () => {
    const { grid } = setup();

    expect(sashOf(grid, 'horizontal').tabIndex).toBe(0);
    expect(sashOf(grid, 'vertical').tabIndex).toBe(-1);
  });

  it('AvPág y RePág pasan el foco de un sash a otro, y la parada va con él', () => {
    const { grid } = setup();
    const first = sashOf(grid, 'horizontal');
    const second = sashOf(grid, 'vertical');
    first.focus();

    const event = keydown(first, 'PageDown');

    expect(document.activeElement).toBe(second);
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
    // Sin esto, la tecla desplazaría la página.
    expect(event.defaultPrevented).toBe(true);

    // Del último vuelve al primero, y al revés.
    keydown(second, 'PageDown');
    expect(document.activeElement).toBe(first);
    keydown(first, 'PageUp');
    expect(document.activeElement).toBe(second);
  });

  it('la parada sigue en su sash cuando el layout se vuelve a pintar', () => {
    const { grid, model } = setup();
    keydown(sashOf(grid, 'horizontal'), 'PageDown');

    model.dispatch({ type: 'setActiveGroup', groupId: model.state.activeGroupId ?? '' });
    grid.layout(800, 600);

    expect(sashOf(grid, 'vertical').tabIndex).toBe(0);
  });

  it('si el sash de la parada deja de poder moverse, pasa al primero que pueda', () => {
    const { grid } = setup();
    keydown(sashOf(grid, 'horizontal'), 'PageDown');

    // Tan estrecho que el reparto vertical se queda sin recorrido no vale:
    // se bloquea todo y se desbloquea.
    grid.locked = true;
    expect(grid.element.querySelectorAll('.dock-sash[tabindex]')).toHaveLength(0);
    grid.locked = false;

    expect(grid.element.querySelectorAll('.dock-sash[tabindex="0"]')).toHaveLength(1);
  });

  it('las flechas mueven el sash un paso, y el modelo cambia', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');

    const event = keydown(sash, 'ArrowRight');

    expect(rootBranch(model.state).sizes).toEqual([256, 544]);
    expect(box(cell(grid, 'a'))).toEqual([0, 0, 256, 600]);
    expect(sash.style.left).toBe('256px');
    expect(sash.getAttribute('aria-valuenow')).toBe('32');
    expect(event.defaultPrevented).toBe(true);

    keydown(sash, 'ArrowLeft');
    keydown(sash, 'ArrowLeft');

    expect(rootBranch(model.state).sizes).toEqual([224, 576]);
  });

  it('el sash de una rama anidada reparte solo esa rama, con las flechas de su eje', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'vertical');

    keydown(sash, 'ArrowUp');

    expect(findBranchSizes(model, 'col')).toEqual([384, 216]);
    expect(rootBranch(model.state).sizes).toEqual([240, 560]);

    // Las del otro eje no son suyas.
    expect(keydown(sash, 'ArrowRight').defaultPrevented).toBe(false);
    expect(findBranchSizes(model, 'col')).toEqual([384, 216]);
  });

  it('Inicio y Fin lo llevan a cada extremo de su recorrido, que respeta los límites', () => {
    const { grid, model } = setup({ limits: { a: { minimumWidth: 100 }, b: { minimumWidth: 200 } } });
    const sash = sashOf(grid, 'horizontal');

    keydown(sash, 'Home');

    expect(rootBranch(model.state).sizes).toEqual([100, 700]);
    expect(sash.getAttribute('aria-valuenow')).toBe('0');

    keydown(sash, 'End');

    expect(rootBranch(model.state).sizes).toEqual([600, 200]);
    expect(sash.getAttribute('aria-valuenow')).toBe('100');
  });

  it('en el extremo, otro paso no cambia el modelo', () => {
    const { grid, model } = setup({ limits: { a: { minimumWidth: 230 } } });
    const sash = sashOf(grid, 'horizontal');
    keydown(sash, 'ArrowLeft');
    expect(rootBranch(model.state).sizes).toEqual([230, 570]);
    const listener = vi.fn();
    model.onDidChange(listener);

    keydown(sash, 'ArrowLeft');

    expect(listener).not.toHaveBeenCalled();
  });

  it('cada pulsación es un arrastre entero: no deja ninguno a medias', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');

    keydown(sash, 'ArrowRight');

    expect(sash.classList.contains('dock-sash-active')).toBe(false);
    // Después, el puntero arrastra como siempre, desde donde ha quedado.
    drag(sash, 256, 300);
    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
  });

  it('a mitad de un arrastre con el puntero, las teclas no cuentan', () => {
    const { grid, model } = setup();
    const sash = sashOf(grid, 'horizontal');
    drag(sash, 240, 300, { release: false });

    keydown(sash, 'End');

    expect(rootBranch(model.state).sizes).toEqual([300, 500]);
  });

  it('bloqueado, los sashes ni se mueven ni reciben el foco', () => {
    const { grid, model } = setup({ locked: true });
    const sash = sashOf(grid, 'horizontal');

    expect(sash.hasAttribute('tabindex')).toBe(false);
    expect(sash.hasAttribute('aria-valuenow')).toBe(false);
    expect(keydown(sash, 'ArrowRight').defaultPrevented).toBe(false);
    expect(rootBranch(model.state).sizes).toEqual([240, 560]);

    grid.locked = false;

    expect(sash.tabIndex).toBe(0);
    expect(sash.getAttribute('aria-valuenow')).toBe('30');
  });

  it('un sash sin recorrido no recibe el foco', () => {
    const { grid } = setup({ limits: { a: { minimumWidth: 240, maximumWidth: 240 } } });

    expect(sashOf(grid, 'horizontal').hasAttribute('tabindex')).toBe(false);
    expect(sashOf(grid, 'vertical').tabIndex).toBe(0);
  });

  it('llevan el nombre que recibe el grid', () => {
    const { grid } = setup({ sashLabel: 'Cambiar tamaño' });
    const { grid: unnamed } = setup();

    expect(sashOf(grid, 'horizontal').getAttribute('aria-label')).toBe('Cambiar tamaño');
    expect(sashOf(grid, 'vertical').getAttribute('aria-label')).toBe('Cambiar tamaño');
    expect(sashOf(unnamed, 'horizontal').hasAttribute('aria-label')).toBe(false);
  });
});

describe('getMaximized', () => {
  it('si el grupo maximizado no cuenta aquí, el grid se pinta entero', () => {
    const { grid, model } = setup({ getMaximized: () => null });

    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });

    expect(box(cell(grid, 'a'))).toEqual([0, 0, 240, 600]);
    expect(box(cell(grid, 'b'))).toEqual([240, 0, 560, 400]);
    expect(grid.element.querySelectorAll('.dock-grid-cell-hidden, .dock-grid-cell-maximized')).toHaveLength(0);
    expect(grid.element.querySelectorAll('.dock-sash')).toHaveLength(2);
    expect(grid.layoutOf(model.state)?.groups.size).toBe(3);
  });

  it('el que cuenta es el que ocupa todo el grid, lo diga o no el modelo', () => {
    const { grid, model } = setup({ getMaximized: () => 'c' });

    expect(model.state.maximizedGroupId).toBeNull();
    expect(box(cell(grid, 'c'))).toEqual([0, 0, 800, 600]);
    expect(cell(grid, 'c').classList.contains('dock-grid-cell-maximized')).toBe(true);
    expect(cell(grid, 'a').classList.contains('dock-grid-cell-hidden')).toBe(true);
    expect([...(grid.layoutOf(model.state)?.groups.keys() ?? [])]).toEqual(['c']);
  });

  it('`refresh` vuelve a pintar con lo que devuelva en ese momento', () => {
    let counts = false;
    const { grid, model } = setup({ getMaximized: (state) => (counts ? state.maximizedGroupId : null) });
    model.dispatch({ type: 'maximizeGroup', groupId: 'b' });
    const onRender = vi.fn();
    grid.onDidRender(onRender);

    counts = true;
    grid.refresh();

    expect(box(cell(grid, 'b'))).toEqual([0, 0, 800, 600]);
    expect(onRender).toHaveBeenCalledOnce();
    expect([...(onRender.mock.calls[0][0].layout?.groups.keys() ?? [])]).toEqual(['b']);
  });

  it('`refresh` no hace nada en un grid destruido', () => {
    const { grid, view } = setup();
    grid.dispose();
    view('a').layout.mockClear();

    grid.refresh();

    expect(view('a').layout).not.toHaveBeenCalled();
  });
});
