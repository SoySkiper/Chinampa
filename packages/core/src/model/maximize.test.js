import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands.js';
import { LayoutError, findPanel, getMaximizedGroup } from './layout.js';
import { deserializeLayout, serializeLayout } from './serialize.js';
import { build, problems, rootBranch, sketch } from './testing.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('./layout.js').LayoutErrorCode} LayoutErrorCode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */

/**
 * @param {string} id
 * @param {LayoutTarget & { activate?: boolean }} [options]
 * @returns {LayoutCommand}
 */
const add = (id, { activate, ...target } = {}) => ({ type: 'addPanel', panel: { id }, target, activate });

/**
 * Id del grupo en el que está un panel.
 *
 * @param {LayoutState} state
 * @param {string} panelId
 */
function groupOf(state, panelId) {
  const location = findPanel(state, panelId);
  if (!location) throw new Error(`No hay ningún panel "${panelId}"`);
  return location.group.id;
}

/**
 * @param {LayoutState} state
 * @param {string} panelId Un panel del grupo que se maximiza.
 */
const maximize = (state, panelId) => applyCommand(state, { type: 'maximizeGroup', groupId: groupOf(state, panelId) });

/**
 * @param {() => unknown} run
 * @param {LayoutErrorCode} code
 */
function expectError(run, code) {
  expect(run).toThrow(LayoutError);
  expect(run).toThrow(expect.objectContaining({ code }));
}

/** `H[(a*) >(b c*)]` */
const sample = () => build(add('a'), add('b', { position: 'right' }), add('c'));

/** `H[>>(a*) (b c*)]` */
const maximized = () => maximize(sample(), 'a');

describe('maximizeGroup', () => {
  it('maximiza un grupo y le da el foco, sin cambiar el layout', () => {
    const state = sample();

    const next = maximize(state, 'a');

    expect(sketch(next)).toBe('H[>>(a*) (b c*)]');
    expect(next.maximizedGroupId).toBe(groupOf(state, 'a'));
    expect(next.activeGroupId).toBe(groupOf(state, 'a'));
    expect(next.root).toBe(state.root);
    expect(problems(next)).toEqual([]);
  });

  it('maximizar el que ya lo está no cambia nada', () => {
    const state = maximized();

    expect(maximize(state, 'a')).toBe(state);
  });

  it('maximizar otro grupo lo pone en el lugar del anterior', () => {
    expect(sketch(maximize(maximized(), 'b'))).toBe('H[(a*) >>(b c*)]');
  });

  it('un grupo de una ventana también se maximiza, y su ventana queda encima', () => {
    const state = build(add('a'), add('b', { position: 'window' }), add('c', { position: 'window' }));
    expect(sketch(state)).toBe('(a*) w3{(b*)} w5{>(c*)}');

    expect(sketch(maximize(state, 'b'))).toBe('(a*) w5{(c*)} w3{>>(b*)}');
  });

  it('el único grupo de un layout sin ventanas recibe el foco, pero no se maximiza', () => {
    const state = build(add('a'), add('b'));

    expect(maximize(state, 'a')).toBe(state);
  });

  it('el único grupo del layout principal sí se maximiza si hay ventanas: las tapa', () => {
    const state = build(add('a'), add('b', { position: 'window' }));

    expect(sketch(maximize(state, 'a'))).toBe('>>(a*) w3{(b*)}');
  });

  it('rechaza un grupo que no existe, y el id de una rama', () => {
    const state = sample();

    expectError(() => applyCommand(state, { type: 'maximizeGroup', groupId: 'nada' }), 'unknown-group');
    expectError(() => applyCommand(state, { type: 'maximizeGroup', groupId: rootBranch(state).id }), 'unknown-group');
    // @ts-expect-error Falta el id del grupo.
    expectError(() => applyCommand(state, { type: 'maximizeGroup' }), 'unknown-group');
  });
});

describe('restoreGroup', () => {
  it('devuelve el grupo a su sitio y le deja el foco', () => {
    const state = maximized();

    const next = applyCommand(state, { type: 'restoreGroup' });

    expect(sketch(next)).toBe('H[>(a*) (b c*)]');
    expect(next.maximizedGroupId).toBeNull();
    expect(next.root).toBe(state.root);
  });

  it('sin ningún grupo maximizado no cambia nada', () => {
    const state = sample();

    expect(applyCommand(state, { type: 'restoreGroup' })).toBe(state);
    expect(applyCommand(build(), { type: 'restoreGroup' })).toBe(build());
  });
});

describe('el grupo maximizado y el foco', () => {
  it.each(
    /** @type {[string, (state: LayoutState) => LayoutCommand, string][]} */ ([
      ['cambiar un panel', () => ({ type: 'updatePanel', panelId: 'b', changes: { title: 'B' } }), 'H[>>(a*) (b c*)]'],
      ['añadirle un panel', () => add('d'), 'H[>>(a d*) (b c*)]'],
      ['añadir un panel a otro grupo sin activarlo', (state) => add('d', { groupId: groupOf(state, 'b'), activate: false }), 'H[>>(a*) (b c* d)]'],
      ['quitar un panel de otro grupo', () => ({ type: 'removePanel', panelId: 'b' }), 'H[>>(a*) (c*)]'],
      ['quitar otro grupo', (state) => ({ type: 'removeGroup', groupId: groupOf(state, 'b') }), '>>(a*)'],
      ['cambiar su cabecera', (state) => ({ type: 'updateGroup', groupId: groupOf(state, 'a'), changes: { header: 'none' } }), 'H[>>(a*) (b c*)]'],
      ['cambiar el reparto', (state) => ({ type: 'setSizes', branchId: rootBranch(state).id, sizes: [3, 1] }), 'H[>>(a*) (b c*)]'],
      ['traerle un panel de otro grupo', (state) => ({ type: 'movePanel', panelId: 'b', target: { groupId: groupOf(state, 'a') } }), 'H[>>(a b*) (c*)]'],
      ['cambiar el orden de sus pestañas', () => ({ type: 'movePanel', panelId: 'a', target: { index: 0 } }), 'H[>>(a*) (b c*)]'],
      ['moverlo a donde ya está', (state) => ({ type: 'moveGroup', groupId: groupOf(state, 'a'), target: { position: 'left' } }), 'H[>>(a*) (b c*)]'],
      ['soltarlo sobre sí mismo', (state) => ({ type: 'moveGroup', groupId: groupOf(state, 'a'), target: { groupId: groupOf(state, 'a') } }), 'H[>>(a*) (b c*)]'],
      ['intercambiarlo consigo mismo', (state) => ({ type: 'swapGroups', groupId: groupOf(state, 'a'), withGroupId: groupOf(state, 'a') }), 'H[>>(a*) (b c*)]'],
    ]),
  )('sigue maximizado al %s', (_name, command, expected) => {
    const state = maximized();

    const next = applyCommand(state, command(state));

    expect(sketch(next)).toBe(expected);
    expect(problems(next)).toEqual([]);
  });

  it.each(
    /** @type {[string, (state: LayoutState) => LayoutCommand, string][]} */ ([
      ['dar el foco a otro grupo', (state) => ({ type: 'setActiveGroup', groupId: groupOf(state, 'b') }), 'H[(a*) >(b c*)]'],
      ['poner a la vista un panel de otro grupo', () => ({ type: 'setActivePanel', panelId: 'b' }), 'H[(a*) >(b* c)]'],
      ['añadir un panel a otro grupo', (state) => add('d', { groupId: groupOf(state, 'b') }), 'H[(a*) >(b c d*)]'],
      ['añadir un panel a un lado', () => add('d', { position: 'bottom' }), 'V[H[(a*) (b c*)] >(d*)]'],
      ['añadir un panel en una ventana', () => add('d', { position: 'window' }), 'H[(a*) (b c*)] w5{>(d*)}'],
      ['mover un panel a otro grupo', (state) => ({ type: 'movePanel', panelId: 'a', target: { groupId: groupOf(state, 'b') } }), '>(b c a*)'],
      ['pasar sus paneles a otro grupo', (state) => ({ type: 'moveGroup', groupId: groupOf(state, 'a'), target: { groupId: groupOf(state, 'b') } }), '>(b c a*)'],
      ['quitarlo', (state) => ({ type: 'removeGroup', groupId: groupOf(state, 'a') }), '>(b c*)'],
      ['quitar su único panel', () => ({ type: 'removePanel', panelId: 'a' }), '>(b c*)'],
      ['moverlo entero a otro lado', (state) => ({ type: 'moveGroup', groupId: groupOf(state, 'a'), target: { position: 'right' } }), 'H[(b c*) >(a*)]'],
      ['mover a otro lado su único panel', () => ({ type: 'movePanel', panelId: 'a', target: { position: 'right' } }), 'H[(b c*) >(a*)]'],
      ['sacarlo a una ventana', (state) => ({ type: 'moveGroup', groupId: groupOf(state, 'a'), target: { position: 'window' } }), '(b c*) w4{>(a*)}'],
      ['intercambiarlo con otro', (state) => ({ type: 'swapGroups', groupId: groupOf(state, 'a'), withGroupId: groupOf(state, 'b') }), 'H[(b c*) >(a*)]'],
      ['intercambiar otro con él', (state) => ({ type: 'swapGroups', groupId: groupOf(state, 'b'), withGroupId: groupOf(state, 'a') }), 'H[>(b c*) (a*)]'],
    ]),
  )('deja de estarlo al %s', (_name, command, expected) => {
    const state = maximized();

    const next = applyCommand(state, command(state));

    expect(sketch(next)).toBe(expected);
    expect(next.maximizedGroupId).toBeNull();
    expect(problems(next)).toEqual([]);
  });

  it('partir el grupo maximizado devuelve el layout, con el panel en su hueco nuevo', () => {
    const state = maximize(sample(), 'b');

    const next = applyCommand(state, {
      type: 'movePanel',
      panelId: 'c',
      target: { groupId: groupOf(state, 'b'), position: 'bottom' },
    });

    expect(sketch(next)).toBe('H[(a*) V[(b*) >(c*)]]');
  });

  it('un grupo maximizado que ya flota deja de estarlo al pedirle otra vez que flote', () => {
    const state = maximize(build(add('a'), add('b', { position: 'window' })), 'b');
    expect(sketch(state)).toBe('(a*) w3{>>(b*)}');

    const next = applyCommand(state, { type: 'moveGroup', groupId: groupOf(state, 'b'), target: { position: 'window' } });

    expect(sketch(next)).toBe('(a*) w3{>(b*)}');
    expect(next.windows).toBe(state.windows);
  });

  it('cargar otro layout no conserva el maximizado', () => {
    const next = applyCommand(maximized(), {
      type: 'load',
      layout: { version: 1, root: { type: 'group', id: 'g1', panels: [{ id: 'a' }] } },
    });

    expect(sketch(next)).toBe('>(a*)');
  });
});

describe('getMaximizedGroup', () => {
  it('devuelve el grupo maximizado, o nada', () => {
    const state = maximized();

    expect(getMaximizedGroup(state)?.panels.map((panel) => panel.id)).toEqual(['a']);
    expect(getMaximizedGroup(sample())).toBeUndefined();
    expect(getMaximizedGroup(build())).toBeUndefined();
  });
});

describe('maximizado: guardar y cargar', () => {
  it('sin grupo maximizado, el layout se guarda sin la propiedad `maximizedGroupId`', () => {
    expect('maximizedGroupId' in serializeLayout(sample())).toBe(false);
  });

  it('lo guarda y lo recupera igual', () => {
    const state = maximized();

    const saved = JSON.parse(JSON.stringify(serializeLayout(state)));
    const loaded = deserializeLayout(saved);

    expect(saved.maximizedGroupId).toBe(groupOf(state, 'a'));
    expect(loaded).toEqual(state);
    expect(sketch(loaded)).toBe('H[>>(a*) (b c*)]');
  });

  it('lo recupera también dentro de una ventana', () => {
    const state = maximize(build(add('a'), add('b', { position: 'window' }), add('c', { position: 'window' })), 'b');

    const loaded = deserializeLayout(JSON.parse(JSON.stringify(serializeLayout(state))));

    expect(loaded).toEqual(state);
    expect(problems(loaded)).toEqual([]);
  });

  it('en un layout escrito a mano, el grupo maximizado recibe el foco', () => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [
          { type: 'group', id: 'izq', panels: [{ id: 'a' }] },
          { type: 'group', id: 'der', panels: [{ id: 'b' }] },
        ],
      },
      activeGroupId: 'izq',
      maximizedGroupId: 'der',
    });

    expect(sketch(state)).toBe('H[(a*) >>(b*)]');
    expect(problems(state)).toEqual([]);
  });

  it.each([['nada'], ['raiz'], [null], [7]])('ignora un grupo maximizado que no existe: %j', (maximizedGroupId) => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        id: 'raiz',
        orientation: 'horizontal',
        children: [
          { type: 'group', id: 'izq', panels: [{ id: 'a' }] },
          { type: 'group', id: 'der', panels: [{ id: 'b' }] },
        ],
      },
      activeGroupId: 'der',
      maximizedGroupId,
    });

    expect(sketch(state)).toBe('H[(a*) >(b*)]');
  });
});
