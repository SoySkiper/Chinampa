import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands.js';
import {
  EMPTY_LAYOUT,
  LayoutError,
  diffPanels,
  findBranch,
  findGroup,
  findPanel,
  findWindow,
  getActiveGroup,
  getGroups,
  getPanels,
  getWindowOf,
} from './layout.js';
import { deserializeLayout, serializeLayout } from './serialize.js';
import { build, problems, sketch } from './testing.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('./layout.js').LayoutErrorCode} LayoutErrorCode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */

/**
 * @param {string} id
 * @param {LayoutTarget} [target]
 * @returns {LayoutCommand}
 */
const add = (id, target) => ({ type: 'addPanel', panel: { id }, target });

/**
 * @param {() => unknown} run
 * @param {LayoutErrorCode} code
 */
function expectError(run, code) {
  expect(run).toThrow(LayoutError);
  expect(run).toThrow(expect.objectContaining({ code }));
}

/** Medidas de una ventana, sin lo demás. @param {LayoutState} state @param {number} [at] */
function boundsOf(state, at = 0) {
  const { x, y, width, height } = state.windows[at];
  return { x, y, width, height };
}

/** `H[(a*) (b*)] w5{>(c*)}` */
function floating() {
  return build(add('a'), add('b', { position: 'right' }), add('c', { position: 'window' }));
}

/** `H[(a*) (b*)] w5{(c*)} w7{>(d*)}` */
function twoWindows() {
  return applyCommand(floating(), add('d', { position: 'window' }));
}

describe('ventanas: añadir y mover', () => {
  it('`window` abre una ventana con el panel, que recibe el foco', () => {
    const state = floating();

    expect(sketch(state)).toBe('H[(a*) (b*)] w5{>(c*)}');
    expect(state.windows).toHaveLength(1);
    expect(state.windows[0].id).toBe('w5');
    expect(problems(state)).toEqual([]);
  });

  it('sin medidas, cada ventana sale un poco más abajo y a la derecha que la anterior', () => {
    const state = twoWindows();

    expect(boundsOf(state, 0)).toEqual({ x: 32, y: 32, width: 400, height: 300 });
    expect(boundsOf(state, 1)).toEqual({ x: 56, y: 56, width: 400, height: 300 });
  });

  it('usa las medidas que se le dan y completa las que faltan', () => {
    const state = build(add('a'), add('b', { position: 'window', bounds: { x: 10, width: 250 } }));

    expect(boundsOf(state)).toEqual({ x: 10, y: 32, width: 250, height: 300 });
  });

  it('con `activate: false`, la ventana se abre y el foco se queda donde estaba', () => {
    const state = applyCommand(build(add('a')), {
      type: 'addPanel',
      panel: { id: 'b' },
      target: { position: 'window' },
      activate: false,
    });

    expect(sketch(state)).toBe('>(a*) w3{(b*)}');
  });

  it('en un layout vacío, la ventana es lo único que hay', () => {
    const state = build(add('a', { position: 'window' }));

    expect(sketch(state)).toBe('vacío w2{>(a*)}');
    expect(state.root).toBeNull();
    expect(getActiveGroup(state)?.id).toBe('g1');
    expect(problems(state)).toEqual([]);
  });

  it('con solo ventanas, un panel añadido a un borde del layout crea el árbol principal', () => {
    const state = applyCommand(build(add('a', { position: 'window' })), add('b', { position: 'left' }));

    expect(sketch(state)).toBe('>(b*) w2{(a*)}');
  });

  it('mover un panel a una ventana lo saca de su grupo', () => {
    const start = build(add('a'), add('b'));

    const state = applyCommand(start, { type: 'movePanel', panelId: 'a', target: { position: 'window' } });

    expect(sketch(state)).toBe('(b*) w3{>(a*)}');
    expect(problems(state)).toEqual([]);
  });

  it('mover a una ventana el único panel de un grupo mueve el grupo, que conserva su id', () => {
    const start = build(add('a'), add('b', { position: 'right' }));
    const groupId = findPanel(start, 'b')?.group.id;

    const state = applyCommand(start, { type: 'movePanel', panelId: 'b', target: { position: 'window' } });

    expect(sketch(state)).toBe('(a*) w4{>(b*)}');
    expect(findPanel(state, 'b')?.group.id).toBe(groupId);
  });

  it('mover un grupo a una ventana se lleva todos sus paneles', () => {
    const start = build(add('a'), add('b'), add('c', { position: 'right' }));

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: 'g1',
      target: { position: 'window', bounds: { x: 5, y: 6, width: 300, height: 200 } },
    });

    expect(sketch(state)).toBe('(c*) w4{>(a b*)}');
    expect(boundsOf(state)).toEqual({ x: 5, y: 6, width: 300, height: 200 });
  });

  it('un grupo que ya es toda su ventana se queda en ella: solo cambian las medidas que se piden', () => {
    const start = floating();

    const moved = applyCommand(start, {
      type: 'moveGroup',
      groupId: 'g4',
      target: { position: 'window', bounds: { x: 200 } },
    });

    expect(moved.windows[0].id).toBe('w5');
    expect(boundsOf(moved)).toEqual({ x: 200, y: 32, width: 400, height: 300 });
    expect(applyCommand(moved, { type: 'moveGroup', groupId: 'g4', target: { position: 'window' } })).toBe(moved);
  });

  it('soltar a un lado de un grupo de una ventana parte la ventana', () => {
    const state = applyCommand(floating(), add('d', { groupId: 'g4', position: 'right' }));

    expect(sketch(state)).toBe('H[(a*) (b*)] w5{H[(c*) >(d*)]}');
    expect(state.windows).toHaveLength(1);
    expect(problems(state)).toEqual([]);
  });

  it('con `windowId` y un borde, el destino es todo lo que hay en la ventana', () => {
    const split = applyCommand(floating(), add('d', { groupId: 'g4', position: 'right' }));

    const state = applyCommand(split, add('e', { windowId: 'w5', position: 'top' }));

    expect(sketch(state)).toBe('H[(a*) (b*)] w5{V[>(e*) H[(c*) (d*)]]}');
  });

  it('sin `windowId`, un borde sigue siendo el del layout principal', () => {
    const state = applyCommand(floating(), add('d', { position: 'bottom' }));

    expect(sketch(state)).toBe('V[H[(a*) (b*)] >(d*)] w5{(c*)}');
  });

  it('entrar en un grupo de una ventana apila en él', () => {
    const state = applyCommand(floating(), { type: 'movePanel', panelId: 'a', target: { groupId: 'g4' } });

    expect(sketch(state)).toBe('(b*) w5{>(c a*)}');
  });

  it('sacar lo último que tiene una ventana la cierra', () => {
    const state = applyCommand(floating(), { type: 'movePanel', panelId: 'c', target: { groupId: 'g1' } });

    expect(sketch(state)).toBe('H[>(a c*) (b*)]');
    expect(state.windows).toEqual([]);
    expect(problems(state)).toEqual([]);
  });

  it('acoplar el grupo de una ventana a un lado del layout la cierra y conserva el grupo', () => {
    const state = applyCommand(floating(), { type: 'moveGroup', groupId: 'g4', target: { position: 'left' } });

    expect(sketch(state)).toBe('H[>(c*) (a*) (b*)]');
    expect(findGroup(state, 'g4')).toBeDefined();
  });

  it('mover un grupo al borde de la ventana en la que está solo no cambia nada', () => {
    const start = floating();

    const state = applyCommand(start, { type: 'moveGroup', groupId: 'g4', target: { windowId: 'w5', position: 'left' } });

    expect(state).toBe(start);
  });

  it('un grupo que ya está en ese borde de su ventana no se mueve', () => {
    const split = applyCommand(floating(), add('d', { groupId: 'g4', position: 'right' }));
    const groupId = /** @type {string} */ (findPanel(split, 'd')?.group.id);

    const state = applyCommand(split, { type: 'moveGroup', groupId, target: { windowId: 'w5', position: 'right' } });

    expect(state).toBe(split);
  });

  it('rechaza un `windowId` que no existe o que no va con un borde', () => {
    const start = floating();

    expectError(() => applyCommand(start, add('d', { windowId: 'w9', position: 'left' })), 'unknown-window');
    expectError(() => applyCommand(start, add('d', { windowId: 'w5' })), 'invalid-command');
    expectError(() => applyCommand(start, add('d', { windowId: 'w5', position: 'center' })), 'invalid-command');
  });

  it('rechaza medidas que no son números finitos o un tamaño que no es positivo', () => {
    /** @param {any} bounds */
    const open = (bounds) => () => applyCommand(EMPTY_LAYOUT, add('a', { position: 'window', bounds }));

    expectError(open({ x: '10' }), 'invalid-command');
    expectError(open({ y: Infinity }), 'invalid-command');
    expectError(open({ width: 0 }), 'invalid-command');
    expectError(open({ height: -5 }), 'invalid-command');
    expectError(open('grande'), 'invalid-command');
  });

  it('el id de una ventana nueva no coincide con el de ningún nodo', () => {
    const start = deserializeLayout({ version: 1, root: { type: 'group', id: 'w1', panels: [{ id: 'a' }] } });

    const state = applyCommand(start, add('b', { position: 'window' }));

    expect(state.windows[0].id).not.toBe('w1');
    expect(problems(state)).toEqual([]);
  });
});

describe('ventanas: quitar, foco e intercambio', () => {
  it('cerrar el último panel de una ventana la quita y pasa el foco a otro grupo', () => {
    const state = applyCommand(floating(), { type: 'removePanel', panelId: 'c' });

    expect(sketch(state)).toBe('H[(a*) >(b*)]');
    expect(state.windows).toEqual([]);
  });

  it('quitar el grupo de una ventana la quita', () => {
    const state = applyCommand(floating(), { type: 'removeGroup', groupId: 'g4' });

    expect(state.windows).toEqual([]);
    expect(problems(state)).toEqual([]);
  });

  it('la ventana del grupo que recibe el foco pasa a ser la de más arriba', () => {
    const start = twoWindows();
    expect(start.windows.map((item) => item.id)).toEqual(['w5', 'w7']);

    const state = applyCommand(start, { type: 'setActiveGroup', groupId: 'g4' });

    expect(state.windows.map((item) => item.id)).toEqual(['w7', 'w5']);
    expect(state.root).toBe(start.root);
    expect(problems(state)).toEqual([]);
  });

  it('dar el foco a un grupo del layout principal no cambia el orden de las ventanas', () => {
    const start = twoWindows();

    const state = applyCommand(start, { type: 'setActiveGroup', groupId: 'g1' });

    expect(state.windows).toBe(start.windows);
    expect(state.activeGroupId).toBe('g1');
  });

  it('intercambia un grupo de una ventana con uno del layout principal', () => {
    const start = floating();

    const state = applyCommand(start, { type: 'swapGroups', groupId: 'g4', withGroupId: 'g1' });

    expect(sketch(state)).toBe('H[>(c*) (b*)] w5{(a*)}');
    expect(boundsOf(state)).toEqual(boundsOf(start));
    expect(problems(state)).toEqual([]);
  });

  it('intercambia dos paneles aunque uno esté en una ventana', () => {
    const state = applyCommand(floating(), { type: 'swapPanels', panelId: 'a', withPanelId: 'c' });

    expect(sketch(state)).toBe('H[(c*) (b*)] w5{>(a*)}');
  });

  it('cambia el reparto de una rama que está dentro de una ventana', () => {
    const split = applyCommand(floating(), add('d', { groupId: 'g4', position: 'right' }));
    const branch = /** @type {import('./layout.js').BranchNode} */ (split.windows[0].root);

    const state = applyCommand(split, { type: 'setSizes', branchId: branch.id, sizes: [100, 300] });

    expect(findBranch(state, branch.id)?.sizes).toEqual([100, 300]);
    expect(state.root).toBe(split.root);
  });

  it('cambia la cabecera de un grupo que está en una ventana', () => {
    const state = applyCommand(floating(), { type: 'updateGroup', groupId: 'g4', changes: { header: 'none' } });

    expect(findGroup(state, 'g4')?.header).toBe('none');
    expect(state.windows[0].id).toBe('w5');
  });
});

describe('removeWindow', () => {
  it('quita la ventana con todos sus grupos', () => {
    let start = floating();
    start = applyCommand(start, add('d', { position: 'right', windowId: 'w5' }));
    expect(sketch(start)).toBe('H[(a*) (b*)] w5{H[(c*) >(d*)]}');

    const state = applyCommand(start, { type: 'removeWindow', windowId: 'w5' });

    expect(sketch(state)).toBe('H[>(a*) (b*)]');
    expect(state.root).toBe(start.root);
    expect(state.windows).toEqual([]);
    expect(problems(state)).toEqual([]);
  });

  it('si el foco estaba en otro sitio, no cambia', () => {
    const start = twoWindows();

    const state = applyCommand(start, { type: 'removeWindow', windowId: 'w5' });

    expect(sketch(state)).toBe('H[(a*) (b*)] w7{>(d*)}');
    expect(state.windows[0]).toBe(start.windows[1]);
  });

  it('si no queda layout principal, el foco pasa a la ventana de más arriba', () => {
    let start = build(add('a', { position: 'window' }), add('b', { position: 'window' }));
    start = applyCommand(start, add('c', { position: 'window' }));
    const [, second, third] = start.windows;

    const state = applyCommand(start, { type: 'removeWindow', windowId: third.id });

    expect(state.windows).toHaveLength(2);
    expect(getWindowOf(state, /** @type {string} */ (state.activeGroupId))).toBe(second);
  });

  it('quitar la única que hay en un layout sin nada más lo deja vacío', () => {
    const start = build(add('a', { position: 'window' }));

    const state = applyCommand(start, { type: 'removeWindow', windowId: start.windows[0].id });

    expect(state.root).toBeNull();
    expect(state.windows).toEqual([]);
    expect(state.activeGroupId).toBeNull();
  });

  it('rechaza una ventana que no existe', () => {
    expectError(() => applyCommand(floating(), { type: 'removeWindow', windowId: 'nada' }), 'unknown-window');
    // @ts-expect-error Falta el id de la ventana.
    expectError(() => applyCommand(floating(), { type: 'removeWindow' }), 'unknown-window');
  });
});

describe('updateWindow', () => {
  it('mueve la ventana o le cambia el tamaño', () => {
    const start = floating();

    const state = applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { x: 120, height: 180 } });

    expect(boundsOf(state)).toEqual({ x: 120, y: 32, width: 400, height: 180 });
    expect(state.windows[0].root).toBe(start.windows[0].root);
    expect(state.activeGroupId).toBe(start.activeGroupId);
    expect(problems(state)).toEqual([]);
  });

  it('con las medidas que ya tiene devuelve el mismo estado', () => {
    const start = floating();

    expect(applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { x: 32 } })).toBe(start);
    expect(applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: {} })).toBe(start);
  });

  it('no cambia el orden de las ventanas', () => {
    const start = twoWindows();

    const state = applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { x: 300 } });

    expect(state.windows.map((item) => item.id)).toEqual(['w5', 'w7']);
  });

  it('rechaza ventanas que no existen, propiedades desconocidas y medidas no válidas', () => {
    const start = floating();
    /** @param {any} changes */
    const update = (changes) => () => applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes });

    expectError(() => applyCommand(start, { type: 'updateWindow', windowId: 'g4', changes: {} }), 'unknown-window');
    expectError(update({ left: 10 }), 'invalid-command');
    expectError(update({ root: null }), 'invalid-command');
    expectError(update({ width: 0 }), 'invalid-command');
    expectError(update({ x: NaN }), 'invalid-command');
    expectError(update(undefined), 'invalid-command');
  });
});

describe('ventanas popout', () => {
  /** `H[(a*) (b*)] w5^{>(c*)}` */
  const popped = () =>
    build(add('a'), add('b', { position: 'right' }), add('c', { position: 'window', popout: true }));

  it('`window` con `popout` abre una ventana popout', () => {
    const state = popped();

    expect(sketch(state)).toBe('H[(a*) (b*)] w5^{>(c*)}');
    expect(state.windows[0].popout).toBe(true);
    expect(problems(state)).toEqual([]);
  });

  it('una ventana que flota no lleva la propiedad', () => {
    expect('popout' in floating().windows[0]).toBe(false);
    expect('popout' in build(add('a', { position: 'window', popout: false })).windows[0]).toBe(false);
  });

  it('sus medidas son las que se le dan, sin tocar', () => {
    const bounds = { x: 2400, y: -120, width: 800, height: 600 };

    const state = build(add('a'), add('b', { position: 'window', popout: true, bounds }));

    expect(boundsOf(state)).toEqual(bounds);
  });

  it('mover un panel o un grupo a una ventana popout lo saca de su árbol', () => {
    const start = build(add('a'), add('b'), add('c', { position: 'right' }));

    const panel = applyCommand(start, { type: 'movePanel', panelId: 'a', target: { position: 'window', popout: true } });
    const group = applyCommand(start, { type: 'moveGroup', groupId: 'g1', target: { position: 'window', popout: true } });

    expect(sketch(panel)).toBe('H[(b*) (c*)] w5^{>(a*)}');
    expect(sketch(group)).toBe('(c*) w4^{>(a b*)}');
    expect(problems(panel)).toEqual([]);
    expect(problems(group)).toEqual([]);
  });

  it('lo que ya es todo lo que hay en su ventana se queda en ella, que pasa a ser popout', () => {
    const start = floating();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: 'g4',
      target: { position: 'window', popout: true, bounds: { x: 1900, y: 40 } },
    });

    expect(sketch(state)).toBe('H[(a*) (b*)] w5^{>(c*)}');
    expect(boundsOf(state)).toEqual({ x: 1900, y: 40, width: 400, height: 300 });
    expect(state.windows[0].root).toBe(start.windows[0].root);
  });

  it('y al revés: `window` sin `popout` la deja flotando sobre el layout', () => {
    const state = applyCommand(popped(), {
      type: 'movePanel',
      panelId: 'c',
      target: { position: 'window', bounds: { x: 10, y: 20 } },
    });

    expect(sketch(state)).toBe('H[(a*) (b*)] w5{>(c*)}');
    expect('popout' in state.windows[0]).toBe(false);
    expect(boundsOf(state)).toEqual({ x: 10, y: 20, width: 400, height: 300 });
  });

  it('`updateWindow` la pasa de flotar a popout y al revés, con medidas o sin ellas', () => {
    const start = floating();

    const out = applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { popout: true, x: 2000 } });
    const back = applyCommand(out, { type: 'updateWindow', windowId: 'w5', changes: { popout: false } });

    expect(out.windows[0].popout).toBe(true);
    expect(boundsOf(out)).toEqual({ x: 2000, y: 32, width: 400, height: 300 });
    expect(out.windows[0].root).toBe(start.windows[0].root);
    expect('popout' in back.windows[0]).toBe(false);
    expect(boundsOf(back)).toEqual(boundsOf(out));
    expect(problems(out)).toEqual([]);
    expect(problems(back)).toEqual([]);
  });

  it('`updateWindow` con lo que la ventana ya es devuelve el mismo estado', () => {
    const start = popped();

    expect(applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { popout: true } })).toBe(start);
    expect(applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { x: 32 } })).toBe(start);
    expect(applyCommand(floating(), { type: 'updateWindow', windowId: 'w5', changes: { popout: false } })).toEqual(
      floating(),
    );
  });

  it('cambiarle las medidas no le quita lo de popout', () => {
    const state = applyCommand(popped(), { type: 'updateWindow', windowId: 'w5', changes: { width: 640 } });

    expect(state.windows[0].popout).toBe(true);
    expect(state.windows[0].width).toBe(640);
  });

  it('lo que cambia dentro de ella no le quita lo de popout', () => {
    let state = applyCommand(popped(), add('d', { groupId: 'g4', position: 'right' }));
    state = applyCommand(state, add('e', { windowId: 'w5', position: 'bottom' }));
    state = applyCommand(state, { type: 'swapGroups', groupId: 'g4', withGroupId: 'g1' });
    state = applyCommand(state, { type: 'removePanel', panelId: 'd' });

    expect(sketch(state)).toBe('H[>(c*) (b*)] w5^{V[(a*) (e*)]}');
    expect(problems(state)).toEqual([]);
  });

  it('desaparece cuando se queda sin paneles, como las demás', () => {
    const state = applyCommand(popped(), { type: 'removePanel', panelId: 'c' });

    expect(state.windows).toHaveLength(0);
  });

  it('rechaza un `popout` que no es `true` ni `false`', () => {
    const start = floating();
    /** @param {any} popout */
    const target = (popout) => () => applyCommand(start, add('z', { position: 'window', popout }));
    /** @param {any} popout */
    const update = (popout) => () =>
      applyCommand(start, { type: 'updateWindow', windowId: 'w5', changes: { popout } });

    expectError(target('sí'), 'invalid-command');
    expectError(target(1), 'invalid-command');
    expectError(target(null), 'invalid-command');
    expectError(update('no'), 'invalid-command');
    expectError(update(0), 'invalid-command');
    expectError(update(null), 'invalid-command');
  });

  it('se guarda y se recupera igual', () => {
    const state = applyCommand(popped(), add('d', { position: 'window' }));

    const saved = JSON.parse(JSON.stringify(serializeLayout(state)));
    const loaded = deserializeLayout(saved);

    expect(saved.windows.map((/** @type {{ popout?: boolean }} */ item) => item.popout)).toEqual([true, undefined]);
    expect(loaded).toEqual(state);
    expect(sketch(loaded)).toBe('H[(a*) (b*)] w5^{(c*)} w7{>(d*)}');
    expect(problems(loaded)).toEqual([]);
  });

  it('acepta `popout` en una ventana escrita a mano, y lo rechaza si no es `true` ni `false`', () => {
    const group = (/** @type {string} */ id) => ({ type: 'group', panels: [{ id }] });
    /** @param {any} popout */
    const load = (popout) => deserializeLayout({ version: 1, windows: [{ root: group('a'), popout }] });

    expect(load(true).windows[0].popout).toBe(true);
    expect('popout' in load(false).windows[0]).toBe(false);
    expect('popout' in load(undefined).windows[0]).toBe(false);
    expectError(() => load('true'), 'invalid-layout');
    expectError(() => load(1), 'invalid-layout');
    expectError(() => load(null), 'invalid-layout');
  });
});

describe('ventanas: consultas', () => {
  it('los grupos y los paneles de las ventanas van detrás de los del layout principal', () => {
    const state = twoWindows();

    expect(getGroups(state).map((group) => group.id)).toEqual(['g1', 'g2', 'g4', 'g6']);
    expect(getPanels(state).map((panel) => panel.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(getGroups(state)).toBe(getGroups(state));
  });

  it('busca paneles, grupos y ramas también dentro de las ventanas', () => {
    const state = applyCommand(floating(), add('d', { groupId: 'g4', position: 'bottom' }));
    const branch = /** @type {import('./layout.js').BranchNode} */ (state.windows[0].root);

    expect(findPanel(state, 'd')?.group.id).toBe('g6');
    expect(findGroup(state, 'g4')?.panels[0].id).toBe('c');
    expect(findBranch(state, branch.id)).toBe(branch);
  });

  it('dice en qué ventana está un grupo', () => {
    const state = floating();

    expect(getWindowOf(state, 'g4')?.id).toBe('w5');
    expect(getWindowOf(state, 'g1')).toBeUndefined();
    expect(getWindowOf(state, 'no-existe')).toBeUndefined();
    expect(findWindow(state, 'w5')).toBe(state.windows[0]);
    expect(findWindow(state, 'g4')).toBeUndefined();
  });

  it('pasar un panel a una ventana ni lo añade ni lo quita', () => {
    const start = build(add('a'), add('b'));
    const state = applyCommand(start, { type: 'movePanel', panelId: 'a', target: { position: 'window' } });

    expect(diffPanels(start, state)).toEqual({ added: [], removed: [] });
  });

  it('un panel que solo estaba en una ventana cuenta como quitado al cerrarla', () => {
    const start = floating();
    const state = applyCommand(start, { type: 'removeGroup', groupId: 'g4' });

    expect(diffPanels(start, state).removed.map((panel) => panel.id)).toEqual(['c']);
    expect(diffPanels(state, start).added.map((panel) => panel.id)).toEqual(['c']);
  });
});

describe('ventanas: guardar y cargar', () => {
  it('un layout sin ventanas se guarda sin la propiedad `windows`', () => {
    expect('windows' in serializeLayout(build(add('a')))).toBe(false);
  });

  it('guarda las ventanas y las recupera iguales', () => {
    const state = applyCommand(twoWindows(), add('e', { groupId: 'g4', position: 'right' }));

    const saved = JSON.parse(JSON.stringify(serializeLayout(state)));
    const loaded = deserializeLayout(saved);

    expect(saved.windows).toHaveLength(2);
    expect(loaded).toEqual(state);
    expect(sketch(loaded)).toBe(sketch(state));
    expect(problems(loaded)).toEqual([]);
  });

  it('acepta ventanas escritas a mano, sin ids ni medidas', () => {
    const state = deserializeLayout({
      version: 1,
      root: { type: 'group', panels: [{ id: 'a' }] },
      windows: [
        { root: { type: 'group', panels: [{ id: 'b' }] } },
        { x: 300, y: 40, width: 200, height: 150, root: { type: 'group', panels: [{ id: 'c' }], header: 'none' } },
      ],
    });

    expect(state.windows).toHaveLength(2);
    expect(boundsOf(state, 0)).toEqual({ x: 32, y: 32, width: 400, height: 300 });
    expect(boundsOf(state, 1)).toEqual({ x: 300, y: 40, width: 200, height: 150 });
    expect(getPanels(state).map((panel) => panel.id)).toEqual(['a', 'b', 'c']);
    expect(problems(state)).toEqual([]);
  });

  it('descarta una ventana que se queda sin paneles', () => {
    const state = deserializeLayout({
      version: 1,
      windows: [{ root: { type: 'group', panels: [] } }, { root: null }, { root: { type: 'group', panels: [{ id: 'a' }] } }],
    });

    expect(state.windows).toHaveLength(1);
    expect(getPanels(state).map((panel) => panel.id)).toEqual(['a']);
  });

  it('si el grupo con el foco está en una ventana, la deja la última', () => {
    const state = deserializeLayout({
      version: 1,
      activeGroupId: 'g-b',
      windows: [
        { id: 'w-b', root: { type: 'group', id: 'g-b', panels: [{ id: 'b' }] } },
        { id: 'w-c', root: { type: 'group', id: 'g-c', panels: [{ id: 'c' }] } },
      ],
    });

    expect(state.windows.map((item) => item.id)).toEqual(['w-c', 'w-b']);
  });

  it('rechaza ventanas mal formadas', () => {
    const group = { type: 'group', panels: [{ id: 'a' }] };
    /** @param {any} windows */
    const load = (windows) => () => deserializeLayout({ version: 1, windows });

    expectError(load({}), 'invalid-layout');
    expectError(load(['w1']), 'invalid-layout');
    expectError(load([{ id: 7, root: group }]), 'invalid-layout');
    expectError(load([{ id: '', root: group }]), 'invalid-layout');
    expectError(load([{ root: group, width: 0 }]), 'invalid-layout');
    expectError(load([{ root: group, x: 'izquierda' }]), 'invalid-layout');
    expectError(load([{ root: { type: 'ventana' } }]), 'invalid-layout');
  });

  it('rechaza ids repetidos entre ventanas y con el layout principal', () => {
    const group = (/** @type {string} */ id, /** @type {string} */ panel) => ({ type: 'group', id, panels: [{ id: panel }] });

    expectError(
      () => deserializeLayout({ version: 1, windows: [{ id: 'w1', root: group('g1', 'a') }, { id: 'w1', root: group('g2', 'b') }] }),
      'duplicate-id',
    );
    expectError(
      () => deserializeLayout({ version: 1, root: group('g1', 'a'), windows: [{ root: group('g1', 'b') }] }),
      'duplicate-id',
    );
    expectError(
      () => deserializeLayout({ version: 1, root: group('g1', 'a'), windows: [{ root: group('g2', 'a') }] }),
      'duplicate-id',
    );
    expectError(
      () => deserializeLayout({ version: 1, root: group('g1', 'a'), windows: [{ id: 'g1', root: group('g2', 'b') }] }),
      'duplicate-id',
    );
  });

  it('los ids que genera no coinciden con los que vienen escritos en las ventanas', () => {
    const state = deserializeLayout({
      version: 1,
      root: { type: 'group', panels: [{ id: 'a' }] },
      windows: [{ id: 'w2', root: { type: 'group', id: 'g1', panels: [{ id: 'b' }] } }],
    });

    expect(problems(state)).toEqual([]);
    expect(getGroups(state).map((item) => item.id)).toEqual(['g2', 'g1']);
  });
});
