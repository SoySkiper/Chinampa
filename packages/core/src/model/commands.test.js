import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands.js';
import { EMPTY_LAYOUT, LayoutError, findPanel, getGroups, getPanels } from './layout.js';
import { build, createRandom, problems, randomCommand, rootBranch, sketch } from './testing.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./commands.js').LayoutPosition} LayoutPosition */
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
 * Id del grupo en el que está un panel.
 *
 * @param {LayoutState} state
 * @param {string} panelId
 */
function groupOf(state, panelId) {
  const location = findPanel(state, panelId);
  if (!location) throw new Error(`No existe el panel "${panelId}" en ${sketch(state)}`);
  return location.group.id;
}

/**
 * Añade el panel `id` a un lado del grupo del panel `beside`.
 *
 * @param {LayoutState} state
 * @param {string} id
 * @param {LayoutPosition} position
 * @param {string} beside
 */
const place = (state, id, position, beside) =>
  applyCommand(state, add(id, { position, groupId: groupOf(state, beside) }));

/** `H[(a*) (b*) >(c*)]` */
function columns() {
  let state = build(add('a'));
  state = place(state, 'b', 'right', 'a');
  return place(state, 'c', 'right', 'b');
}

/** `H[(a b*) >(c*)]` */
function twoTabs() {
  return place(build(add('a'), add('b')), 'c', 'right', 'a');
}

/**
 * @param {() => unknown} run
 * @param {LayoutErrorCode} code
 */
function expectError(run, code) {
  expect(run).toThrow(LayoutError);
  expect(run).toThrow(expect.objectContaining({ code }));
}

describe('addPanel', () => {
  it('en un layout vacío crea el primer grupo', () => {
    const state = build(add('a'));

    expect(sketch(state)).toBe('>(a*)');
    expect(state.nextId).toBe(2);
    expect(problems(state)).toEqual([]);
  });

  it('sin destino va al final del grupo con el foco y queda a la vista', () => {
    const state = applyCommand(place(build(add('a')), 'b', 'right', 'a'), add('c'));

    expect(sketch(state)).toBe('H[(a*) >(b c*)]');
  });

  it('con groupId va a ese grupo, que recibe el foco', () => {
    const start = columns();

    const state = applyCommand(start, add('d', { groupId: groupOf(start, 'a') }));

    expect(sketch(state)).toBe('H[>(a d*) (b*) (c*)]');
  });

  it.each([
    [0, '>(c* a b)'],
    [1, '>(a c* b)'],
    [1.4, '>(a c* b)'],
    [-5, '>(c* a b)'],
    [99, '>(a b c*)'],
    [NaN, '>(a b c*)'],
  ])('con index %s queda en esa posición, acotada al grupo', (index, expected) => {
    const state = applyCommand(build(add('a'), add('b')), add('c', { index }));

    expect(sketch(state)).toBe(expected);
  });

  it('con activate false no queda a la vista', () => {
    const state = applyCommand(build(add('a')), { type: 'addPanel', panel: { id: 'b' }, activate: false });

    expect(sketch(state)).toBe('>(a* b)');
  });

  it('con activate false en un hueco nuevo, el foco no cambia', () => {
    const start = build(add('a'));

    const state = applyCommand(start, {
      type: 'addPanel',
      panel: { id: 'b' },
      target: { groupId: groupOf(start, 'a'), position: 'right' },
      activate: false,
    });

    expect(sketch(state)).toBe('H[>(a*) (b*)]');
  });

  it('con activate false en un layout vacío, el grupo recibe el foco igualmente', () => {
    expect(sketch(build({ type: 'addPanel', panel: { id: 'a' }, activate: false }))).toBe('>(a*)');
  });

  it.each([
    ['right', 'H[(a*) >(b*)]'],
    ['left', 'H[>(b*) (a*)]'],
    ['bottom', 'V[(a*) >(b*)]'],
    ['top', 'V[>(b*) (a*)]'],
  ])('a un lado de un grupo (%s) crea un hueco nuevo', (position, expected) => {
    const state = place(build(add('a')), 'b', /** @type {LayoutPosition} */ (position), 'a');

    expect(sketch(state)).toBe(expected);
    expect(rootBranch(state).sizes).toEqual([1, 1]);
    expect(problems(state)).toEqual([]);
  });

  it('si la rama del destino ya reparte en ese eje, el destino cede la mitad de su hueco', () => {
    let state = place(build(add('a')), 'b', 'right', 'a');
    state = applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [300, 100] });

    state = place(state, 'c', 'right', 'a');

    expect(sketch(state)).toBe('H[(a*) >(c*) (b*)]');
    expect(rootBranch(state).sizes).toEqual([150, 150, 100]);
  });

  it('si la rama del destino reparte en el otro eje, el destino pasa a ser una rama', () => {
    const state = place(place(build(add('a')), 'b', 'right', 'a'), 'c', 'bottom', 'b');

    expect(sketch(state)).toBe('H[(a*) V[(b*) >(c*)]]');
    expect(problems(state)).toEqual([]);
  });

  it.each([
    ['left', 'H[>(c*) (a*) (b*)]', [200, 300, 100]],
    ['right', 'H[(a*) (b*) >(c*)]', [300, 100, 200]],
  ])('en un borde del layout (%s) recibe la media de los huecos que ya hay', (position, expected, sizes) => {
    let state = place(build(add('a')), 'b', 'right', 'a');
    state = applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [300, 100] });

    state = applyCommand(state, add('c', { position: /** @type {LayoutPosition} */ (position) }));

    expect(sketch(state)).toBe(expected);
    expect(rootBranch(state).sizes).toEqual(sizes);
  });

  it('en un borde del layout que reparte en el otro eje, envuelve todo el árbol', () => {
    const start = place(build(add('a')), 'b', 'right', 'a');

    const state = applyCommand(start, add('c', { position: 'bottom' }));

    expect(sketch(state)).toBe('V[H[(a*) (b*)] >(c*)]');
    expect(rootBranch(state).sizes).toEqual([1, 1]);
    expect(rootBranch(state).children[0]).toBe(start.root);
  });

  describe('con `size`', () => {
    it.each([
      ['left', [0.25, 0.75]],
      ['right', [0.75, 0.25]],
    ])('a un lado (%s) de un grupo que pasa a ser una rama, se queda esa parte', (position, sizes) => {
      const start = build(add('a'));

      const state = applyCommand(
        start,
        add('b', { position: /** @type {LayoutPosition} */ (position), groupId: groupOf(start, 'a'), size: 0.25 }),
      );

      expect(rootBranch(state).sizes).toEqual(sizes);
    });

    it.each([
      ['left', 'H[>(c*) (a*) (b*)]', [100, 300, 100]],
      ['right', 'H[(a*) >(c*) (b*)]', [300, 100, 100]],
    ])('a un lado (%s) de un grupo cuya rama ya reparte en ese eje, se queda esa parte de su hueco', (position, expected, sizes) => {
      let state = place(build(add('a')), 'b', 'right', 'a');
      state = applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [400, 100] });

      state = applyCommand(
        state,
        add('c', { position: /** @type {LayoutPosition} */ (position), groupId: groupOf(state, 'a'), size: 0.25 }),
      );

      expect(sketch(state)).toBe(expected);
      expect(rootBranch(state).sizes).toEqual(sizes);
    });

    it('en un borde del layout que ya reparte en ese eje, se queda esa parte del layout', () => {
      let state = place(build(add('a')), 'b', 'right', 'a');
      state = applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [200, 100] });

      state = applyCommand(state, add('c', { position: 'left', size: 0.25 }));

      // 100 de 400: la cuarta parte.
      expect(rootBranch(state).sizes).toEqual([100, 200, 100]);
    });

    it('en un borde del layout que reparte en el otro eje, se queda esa parte', () => {
      const start = place(build(add('a')), 'b', 'right', 'a');

      const state = applyCommand(start, add('c', { position: 'bottom', size: 0.2 }));

      expect(sketch(state)).toBe('V[H[(a*) (b*)] >(c*)]');
      expect(rootBranch(state).sizes).toEqual([0.8, 0.2]);
    });

    it('vale también para un panel o un grupo que se mueven', () => {
      const start = columns();

      const moved = applyCommand(start, {
        type: 'moveGroup',
        groupId: groupOf(start, 'c'),
        target: { position: 'bottom', groupId: groupOf(start, 'a'), size: 0.25 },
      });

      expect(sketch(moved)).toBe('H[V[(a*) >(c*)] (b*)]');
      const column = /** @type {import('./layout.js').BranchNode} */ (rootBranch(moved).children[0]);
      expect(column.sizes).toEqual([0.75, 0.25]);
    });

    it.each([0, 1, -0.5, 2, Number.NaN, '0.5'])('rechaza %s', (size) => {
      const start = build(add('a'));

      expectError(
        () => applyCommand(start, add('b', /** @type {any} */ ({ position: 'right', size }))),
        'invalid-command',
      );
    });
  });

  describe('con `group`', () => {
    it('el grupo que se crea a un lado nace con esas opciones', () => {
      const start = build(add('a'));

      const state = applyCommand(start, add('b', { position: 'right', group: { header: 'none', minimumWidth: 200 } }));

      expect(findPanel(state, 'b')?.group).toMatchObject({ header: 'none', minimumWidth: 200 });
      expect(findPanel(state, 'a')?.group.header).toBeUndefined();
    });

    it('vale en un layout vacío y en una ventana', () => {
      const first = applyCommand(EMPTY_LAYOUT, add('a', { group: { header: 'none' } }));
      const second = applyCommand(first, add('b', { position: 'window', group: { maximumWidth: 300 } }));

      expect(findPanel(first, 'a')?.group.header).toBe('none');
      expect(findPanel(second, 'b')?.group.maximumWidth).toBe(300);
    });

    it('si el panel va a un grupo que ya existe, no las cambia', () => {
      const start = build(add('a'));

      const state = applyCommand(start, add('b', { group: { header: 'none' } }));

      expect(findPanel(state, 'b')?.group.header).toBeUndefined();
    });

    it('un panel que se mueve a un hueco nuevo estrena grupo con ellas', () => {
      const start = build(add('a'), add('b'));

      const state = applyCommand(start, {
        type: 'movePanel',
        panelId: 'b',
        target: { position: 'right', group: { header: 'none' } },
      });

      expect(findPanel(state, 'b')?.group.header).toBe('none');
    });

    it('un grupo que se mueve conserva las suyas', () => {
      const start = columns();

      const state = applyCommand(start, {
        type: 'movePanel',
        panelId: 'c',
        target: { position: 'left', group: { header: 'none' } },
      });

      expect(findPanel(state, 'c')?.group.header).toBeUndefined();
    });

    it('rechaza opciones desconocidas o mal formadas', () => {
      const start = build(add('a'));
      /** @param {unknown} group */
      const run = (group) => () =>
        applyCommand(start, add('b', /** @type {any} */ ({ position: 'right', group })));

      expectError(run({ cabecera: 'none' }), 'invalid-command');
      expectError(run({ minimumWidth: -1 }), 'invalid-command');
      expectError(run({ minimumWidth: 300, maximumWidth: 200 }), 'invalid-command');
      expectError(run('none'), 'invalid-command');
    });
  });

  it('genera el id del panel si no viene', () => {
    const state = build({ type: 'addPanel', panel: { title: 'Mapa' } });

    expect(getPanels(state)).toEqual([{ id: 'p1', title: 'Mapa' }]);
    expect(getGroups(state)[0].id).toBe('g2');
  });

  it('los ids generados saltan los que ya están en uso', () => {
    const state = build(add('p2'), { type: 'addPanel', panel: {} });

    expect(getPanels(state).map((panel) => panel.id)).toEqual(['p2', 'p3']);
  });

  it('no reutiliza el id de un grupo que se quitó', () => {
    const state = build(add('a'), { type: 'removePanel', panelId: 'a' }, add('b'));

    expect(groupOf(state, 'b')).toBe('g2');
  });

  it('no modifica el estado anterior y comparte lo que no cambia', () => {
    const start = columns();
    const before = sketch(start);

    const state = applyCommand(start, add('d', { groupId: groupOf(start, 'a') }));

    expect(sketch(start)).toBe(before);
    expect(state).not.toBe(start);
    expect(findPanel(state, 'b')?.group).toBe(findPanel(start, 'b')?.group);
    expect(findPanel(state, 'a')?.group).not.toBe(findPanel(start, 'a')?.group);
  });

  it('rechaza un id de panel repetido', () => {
    expectError(() => applyCommand(build(add('a')), add('a')), 'duplicate-id');
  });

  it('rechaza un grupo de destino que no existe', () => {
    expectError(() => applyCommand(build(add('a')), add('b', { groupId: 'no-existe' })), 'unknown-group');
    expectError(() => applyCommand(EMPTY_LAYOUT, add('a', { groupId: 'g1' })), 'unknown-group');
  });

  it('rechaza una posición desconocida, un destino o un panel mal formados', () => {
    const start = build(add('a'));

    expectError(() => applyCommand(start, add('b', /** @type {any} */ ({ position: 'arriba' }))), 'invalid-command');
    expectError(() => applyCommand(start, add('b', /** @type {any} */ ('g1'))), 'invalid-command');
    expectError(
      () => applyCommand(start, { type: 'addPanel', panel: /** @type {any} */ ({ id: 'b', tittle: 'x' }) }),
      'invalid-command',
    );
  });
});

describe('removePanel', () => {
  it('quita un panel que no está a la vista sin cambiar el que lo está', () => {
    const state = applyCommand(build(add('a'), add('b'), add('c')), { type: 'removePanel', panelId: 'a' });

    expect(sketch(state)).toBe('>(b c*)');
  });

  it('si estaba a la vista, pasa a estarlo el que ocupa su sitio', () => {
    const start = build(add('a'), add('b'), add('c'), { type: 'setActivePanel', panelId: 'b' });

    expect(sketch(applyCommand(start, { type: 'removePanel', panelId: 'b' }))).toBe('>(a c*)');
  });

  it('si estaba a la vista y era el último, pasa a estarlo el anterior', () => {
    const start = build(add('a'), add('b'), add('c'));

    expect(sketch(applyCommand(start, { type: 'removePanel', panelId: 'c' }))).toBe('>(a b*)');
  });

  it('si era el único panel del grupo, el grupo desaparece y la rama se simplifica', () => {
    const start = place(build(add('a')), 'b', 'right', 'a');

    const state = applyCommand(start, { type: 'removePanel', panelId: 'b' });

    expect(sketch(state)).toBe('>(a*)');
    expect(state.root).toBe(findPanel(start, 'a')?.group);
  });

  it('al simplificarse, una rama se funde con la de su misma orientación', () => {
    let state = place(build(add('a')), 'b', 'right', 'a');
    state = place(state, 'c', 'bottom', 'b');
    state = place(state, 'd', 'right', 'c');
    expect(sketch(state)).toBe('H[(a*) V[(b*) H[(c*) >(d*)]]]');
    const rootId = rootBranch(state).id;

    state = applyCommand(state, { type: 'removePanel', panelId: 'b' });

    expect(sketch(state)).toBe('H[(a*) (c*) >(d*)]');
    expect(rootBranch(state).id).toBe(rootId);
    expect(rootBranch(state).sizes).toEqual([1, 0.5, 0.5]);
    expect(problems(state)).toEqual([]);
  });

  it('si desaparece el grupo con el foco, lo recibe el siguiente', () => {
    const start = columns();
    const focused = applyCommand(start, { type: 'setActiveGroup', groupId: groupOf(start, 'b') });

    expect(sketch(applyCommand(focused, { type: 'removePanel', panelId: 'b' }))).toBe('H[(a*) >(c*)]');
  });

  it('si desaparece el grupo con el foco y era el último, lo recibe el anterior', () => {
    expect(sketch(applyCommand(columns(), { type: 'removePanel', panelId: 'c' }))).toBe('H[(a*) >(b*)]');
  });

  it('si desaparece otro grupo, el foco no cambia', () => {
    expect(sketch(applyCommand(columns(), { type: 'removePanel', panelId: 'a' }))).toBe('H[(b*) >(c*)]');
  });

  it('quitar el último panel deja el layout vacío', () => {
    const state = build(add('a'), { type: 'removePanel', panelId: 'a' });

    expect(state).toEqual({ root: null, windows: [], activeGroupId: null, maximizedGroupId: null, nextId: 2 });
    expect(sketch(state)).toBe('vacío');
  });

  it('rechaza un panel que no existe', () => {
    expectError(() => applyCommand(columns(), { type: 'removePanel', panelId: 'z' }), 'unknown-panel');
  });
});

describe('movePanel', () => {
  it('reordena dentro de su grupo y lo deja a la vista', () => {
    const start = build(add('a'), add('b'), add('c'));
    const groupId = groupOf(start, 'a');

    expect(sketch(applyCommand(start, { type: 'movePanel', panelId: 'a', target: { groupId, index: 2 } }))).toBe(
      '>(b c a*)',
    );
    expect(sketch(applyCommand(start, { type: 'movePanel', panelId: 'a', target: { groupId, index: 1 } }))).toBe(
      '>(b a* c)',
    );
    expect(sketch(applyCommand(start, { type: 'movePanel', panelId: 'c', target: { groupId, index: 0 } }))).toBe(
      '>(c* a b)',
    );
  });

  it('si ya está en ese sitio, a la vista y con el foco, devuelve el mismo estado', () => {
    const start = build(add('a'), add('b'), add('c'));

    expect(applyCommand(start, { type: 'movePanel', panelId: 'c' })).toBe(start);
    expect(applyCommand(start, { type: 'movePanel', panelId: 'c', target: { index: 2 } })).toBe(start);
  });

  it('si ya está en ese sitio pero no a la vista, pasa a estarlo', () => {
    const start = build(add('a'), add('b'), add('c'));

    expect(sketch(applyCommand(start, { type: 'movePanel', panelId: 'a', target: { index: 0 } }))).toBe('>(a* b c)');
  });

  it('pasa a otro grupo, queda a la vista y el grupo recibe el foco', () => {
    const start = applyCommand(twoTabs(), { type: 'setActiveGroup', groupId: groupOf(twoTabs(), 'a') });
    expect(sketch(start)).toBe('H[>(a b*) (c*)]');

    const state = applyCommand(start, { type: 'movePanel', panelId: 'a', target: { groupId: groupOf(start, 'c') } });

    expect(sketch(state)).toBe('H[(b*) >(c a*)]');
  });

  it('pasa a otro grupo en la posición pedida', () => {
    const start = twoTabs();

    const state = applyCommand(start, {
      type: 'movePanel',
      panelId: 'a',
      target: { groupId: groupOf(start, 'c'), index: 0 },
    });

    expect(sketch(state)).toBe('H[(b*) >(a* c)]');
  });

  it('sin destino va al grupo con el foco', () => {
    expect(sketch(applyCommand(twoTabs(), { type: 'movePanel', panelId: 'a' }))).toBe('H[(b*) >(c a*)]');
  });

  it('si era el único panel de su grupo, el grupo desaparece', () => {
    const start = place(build(add('a')), 'b', 'right', 'a');

    const state = applyCommand(start, { type: 'movePanel', panelId: 'b', target: { groupId: groupOf(start, 'a') } });

    expect(sketch(state)).toBe('>(a b*)');
  });

  it('a un lado de otro grupo crea un hueco nuevo', () => {
    const start = twoTabs();

    const state = applyCommand(start, {
      type: 'movePanel',
      panelId: 'b',
      target: { groupId: groupOf(start, 'c'), position: 'bottom' },
    });

    expect(sketch(state)).toBe('H[(a*) V[(c*) >(b*)]]');
    expect(problems(state)).toEqual([]);
  });

  it('a un lado de su propio grupo lo divide', () => {
    const start = build(add('a'), add('b'));

    const state = applyCommand(start, {
      type: 'movePanel',
      panelId: 'b',
      target: { groupId: groupOf(start, 'b'), position: 'right' },
    });

    expect(sketch(state)).toBe('H[(a*) >(b*)]');
  });

  it('en un borde del layout envuelve todo el árbol', () => {
    const state = applyCommand(twoTabs(), { type: 'movePanel', panelId: 'a', target: { position: 'top' } });

    expect(sketch(state)).toBe('V[>(a*) H[(b*) (c*)]]');
  });

  it('el único panel de un grupo se mueve con su grupo, que conserva el id', () => {
    const start = columns();

    const state = applyCommand(start, {
      type: 'movePanel',
      panelId: 'c',
      target: { groupId: groupOf(start, 'a'), position: 'left' },
    });

    expect(sketch(state)).toBe('H[>(c*) (a*) (b*)]');
    expect(findPanel(state, 'c')?.group).toBe(findPanel(start, 'c')?.group);
  });

  it('el único panel de un grupo, a un lado de su propio grupo, no cambia nada', () => {
    const start = columns();

    const state = applyCommand(start, {
      type: 'movePanel',
      panelId: 'c',
      target: { groupId: groupOf(start, 'c'), position: 'top' },
    });

    expect(state).toBe(start);
  });

  it('rechaza un panel o un grupo de destino que no existen', () => {
    const start = columns();

    expectError(() => applyCommand(start, { type: 'movePanel', panelId: 'z' }), 'unknown-panel');
    expectError(
      () => applyCommand(start, { type: 'movePanel', panelId: 'a', target: { groupId: 'z' } }),
      'unknown-group',
    );
  });
});

describe('swapPanels', () => {
  /** `H[(a b*) >(c d*)]` */
  const twoGroups = () => applyCommand(twoTabs(), add('d'));

  it('cada panel pasa al grupo y a la posición del otro', () => {
    const state = applyCommand(twoGroups(), { type: 'swapPanels', panelId: 'a', withPanelId: 'd' });

    expect(sketch(state)).toBe('H[(d b*) >(c a*)]');
    expect(problems(state)).toEqual([]);
  });

  it('el panel queda a la vista, su grupo recibe el foco y el otro hereda que estuviera a la vista', () => {
    const state = applyCommand(twoGroups(), { type: 'swapPanels', panelId: 'd', withPanelId: 'a' });

    expect(sketch(state)).toBe('H[>(d* b) (c a*)]');
  });

  it('los grupos conservan su id, sus opciones y su hueco', () => {
    let start = columns();
    start = applyCommand(start, { type: 'updateGroup', groupId: groupOf(start, 'a'), changes: { header: 'none' } });
    start = applyCommand(start, { type: 'setSizes', branchId: rootBranch(start).id, sizes: [100, 200, 300] });

    const state = applyCommand(start, { type: 'swapPanels', panelId: 'a', withPanelId: 'c' });

    expect(sketch(state)).toBe('H[(c*) (b*) >(a*)]');
    expect(groupOf(state, 'c')).toBe(groupOf(start, 'a'));
    expect(groupOf(state, 'a')).toBe(groupOf(start, 'c'));
    expect(findPanel(state, 'c')?.group.header).toBe('none');
    expect(findPanel(state, 'a')?.group.header).toBeUndefined();
    expect(rootBranch(state).sizes).toEqual([100, 200, 300]);
    expect(rootBranch(state).children[1]).toBe(rootBranch(start).children[1]);
    expect(problems(state)).toEqual([]);
  });

  it('dentro del mismo grupo intercambia sus posiciones', () => {
    const start = build(add('a'), add('b'), add('c'));

    expect(sketch(applyCommand(start, { type: 'swapPanels', panelId: 'a', withPanelId: 'c' }))).toBe('>(c b a*)');
  });

  it('consigo mismo solo queda a la vista y con el foco', () => {
    const state = applyCommand(twoGroups(), { type: 'swapPanels', panelId: 'a', withPanelId: 'a' });

    expect(sketch(state)).toBe('H[>(a* b) (c d*)]');
    expect(applyCommand(state, { type: 'swapPanels', panelId: 'a', withPanelId: 'a' })).toBe(state);
  });

  it('rechaza un panel que no existe', () => {
    const start = columns();

    expectError(() => applyCommand(start, { type: 'swapPanels', panelId: 'z', withPanelId: 'a' }), 'unknown-panel');
    expectError(() => applyCommand(start, { type: 'swapPanels', panelId: 'a', withPanelId: 'z' }), 'unknown-panel');
  });
});

describe('moveGroup', () => {
  /** `H[(a b*) >(c d*)]` */
  const twoGroups = () => applyCommand(twoTabs(), add('d'));

  it('con center pasa sus paneles al grupo de destino y conserva el que estaba a la vista', () => {
    const start = twoGroups();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: groupOf(start, 'a'),
      target: { groupId: groupOf(start, 'c') },
    });

    expect(sketch(state)).toBe('>(c d a b*)');
    expect(state.root).not.toBeNull();
    expect(problems(state)).toEqual([]);
  });

  it('con center e index inserta sus paneles en esa posición', () => {
    const start = twoGroups();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: groupOf(start, 'a'),
      target: { groupId: groupOf(start, 'c'), index: 0 },
    });

    expect(sketch(state)).toBe('>(a b* c d)');
  });

  it('sobre sí mismo solo recibe el foco', () => {
    const start = twoGroups();
    const groupId = groupOf(start, 'a');

    const state = applyCommand(start, { type: 'moveGroup', groupId, target: { groupId } });

    expect(sketch(state)).toBe('H[>(a b*) (c d*)]');
    expect(state.root).toBe(start.root);
    expect(applyCommand(state, { type: 'moveGroup', groupId, target: { groupId, position: 'left' } })).toBe(state);
  });

  it('a un lado de otro grupo se mueve entero y conserva el id', () => {
    const start = columns();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: groupOf(start, 'a'),
      target: { groupId: groupOf(start, 'c'), position: 'right' },
    });

    expect(sketch(state)).toBe('H[(b*) (c*) >(a*)]');
    expect(findPanel(state, 'a')?.group).toBe(findPanel(start, 'a')?.group);
  });

  it('al moverse, el destino le cede la mitad de su hueco', () => {
    let state = columns();
    state = applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [100, 200, 300] });

    state = applyCommand(state, {
      type: 'moveGroup',
      groupId: groupOf(state, 'a'),
      target: { groupId: groupOf(state, 'c'), position: 'right' },
    });

    expect(rootBranch(state).sizes).toEqual([200, 150, 150]);
  });

  it.each([
    ['a la derecha de su vecino izquierdo', 'b', 'a', 'right'],
    ['a la izquierda de su vecino derecho', 'b', 'c', 'left'],
    ['en el borde izquierdo del layout', 'a', undefined, 'left'],
    ['en el borde derecho del layout', 'c', undefined, 'right'],
  ])('si ya está %s, el árbol no cambia', (_, panelId, beside, position) => {
    const start = columns();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: groupOf(start, panelId),
      target: {
        groupId: beside === undefined ? undefined : groupOf(start, beside),
        position: /** @type {LayoutPosition} */ (position),
      },
    });

    expect(state.root).toBe(start.root);
    expect(state.activeGroupId).toBe(groupOf(start, panelId));
  });

  it('en un borde del layout que reparte en el otro eje, envuelve el resto del árbol', () => {
    const start = columns();

    const state = applyCommand(start, {
      type: 'moveGroup',
      groupId: groupOf(start, 'b'),
      target: { position: 'bottom' },
    });

    expect(sketch(state)).toBe('V[H[(a*) (c*)] >(b*)]');
    expect(problems(state)).toEqual([]);
  });

  it('el único grupo del layout no se puede mover a un borde', () => {
    const start = build(add('a'));

    expect(applyCommand(start, { type: 'moveGroup', groupId: groupOf(start, 'a'), target: { position: 'left' } })).toBe(
      start,
    );
  });

  it('rechaza un grupo que no existe', () => {
    expectError(() => applyCommand(columns(), { type: 'moveGroup', groupId: 'z' }), 'unknown-group');
  });
});

describe('swapGroups', () => {
  it('cada grupo ocupa el sitio del otro, con todos sus paneles', () => {
    const start = applyCommand(twoTabs(), add('d'));
    expect(sketch(start)).toBe('H[(a b*) >(c d*)]');

    const state = applyCommand(start, {
      type: 'swapGroups',
      groupId: groupOf(start, 'a'),
      withGroupId: groupOf(start, 'c'),
    });

    expect(sketch(state)).toBe('H[(c d*) >(a b*)]');
    expect(findPanel(state, 'a')?.group).toBe(findPanel(start, 'a')?.group);
    expect(findPanel(state, 'c')?.group).toBe(findPanel(start, 'c')?.group);
    expect(problems(state)).toEqual([]);
  });

  it('el reparto del espacio no cambia', () => {
    let start = columns();
    start = applyCommand(start, { type: 'setSizes', branchId: rootBranch(start).id, sizes: [100, 200, 300] });

    const state = applyCommand(start, {
      type: 'swapGroups',
      groupId: groupOf(start, 'a'),
      withGroupId: groupOf(start, 'c'),
    });

    expect(sketch(state)).toBe('H[(c*) (b*) >(a*)]');
    expect(rootBranch(state).id).toBe(rootBranch(start).id);
    expect(rootBranch(state).sizes).toEqual([100, 200, 300]);
  });

  it('intercambia grupos de ramas distintas', () => {
    const start = place(place(build(add('a')), 'b', 'right', 'a'), 'c', 'bottom', 'b');
    expect(sketch(start)).toBe('H[(a*) V[(b*) >(c*)]]');

    const state = applyCommand(start, {
      type: 'swapGroups',
      groupId: groupOf(start, 'a'),
      withGroupId: groupOf(start, 'c'),
    });

    expect(sketch(state)).toBe('H[(c*) V[(b*) >(a*)]]');
    expect(problems(state)).toEqual([]);
  });

  it('consigo mismo solo recibe el foco', () => {
    const start = columns();
    const groupId = groupOf(start, 'a');

    const state = applyCommand(start, { type: 'swapGroups', groupId, withGroupId: groupId });

    expect(state.root).toBe(start.root);
    expect(state.activeGroupId).toBe(groupId);
    expect(applyCommand(state, { type: 'swapGroups', groupId, withGroupId: groupId })).toBe(state);
  });

  it('rechaza un grupo que no existe', () => {
    const start = columns();
    const groupId = groupOf(start, 'a');

    expectError(() => applyCommand(start, { type: 'swapGroups', groupId: 'z', withGroupId: groupId }), 'unknown-group');
    expectError(() => applyCommand(start, { type: 'swapGroups', groupId, withGroupId: 'z' }), 'unknown-group');
  });
});

describe('removeGroup', () => {
  it('quita el grupo con todos sus paneles', () => {
    const start = twoTabs();

    const state = applyCommand(start, { type: 'removeGroup', groupId: groupOf(start, 'a') });

    expect(sketch(state)).toBe('>(c*)');
  });

  it('si tenía el foco, lo recibe el grupo vecino', () => {
    const start = twoTabs();

    expect(sketch(applyCommand(start, { type: 'removeGroup', groupId: groupOf(start, 'c') }))).toBe('>(a b*)');
  });

  it('rechaza un grupo que no existe', () => {
    expectError(() => applyCommand(columns(), { type: 'removeGroup', groupId: 'z' }), 'unknown-group');
  });
});

describe('setActivePanel y setActiveGroup', () => {
  it('setActivePanel pone el panel a la vista y da el foco a su grupo', () => {
    expect(sketch(applyCommand(twoTabs(), { type: 'setActivePanel', panelId: 'a' }))).toBe('H[>(a* b) (c*)]');
  });

  it('setActivePanel sobre un panel que ya está a la vista solo mueve el foco', () => {
    const start = twoTabs();

    const state = applyCommand(start, { type: 'setActivePanel', panelId: 'b' });

    expect(sketch(state)).toBe('H[>(a b*) (c*)]');
    expect(state.root).toBe(start.root);
  });

  it('setActiveGroup da el foco al grupo', () => {
    const start = columns();

    expect(sketch(applyCommand(start, { type: 'setActiveGroup', groupId: groupOf(start, 'a') }))).toBe(
      'H[>(a*) (b*) (c*)]',
    );
  });

  it('si no cambia nada, devuelven el mismo estado', () => {
    const start = columns();

    expect(applyCommand(start, { type: 'setActivePanel', panelId: 'c' })).toBe(start);
    expect(applyCommand(start, { type: 'setActiveGroup', groupId: groupOf(start, 'c') })).toBe(start);
  });

  it('rechazan lo que no existe', () => {
    const start = columns();

    expectError(() => applyCommand(start, { type: 'setActivePanel', panelId: 'z' }), 'unknown-panel');
    expectError(() => applyCommand(start, { type: 'setActiveGroup', groupId: 'z' }), 'unknown-group');
    expectError(() => applyCommand(start, { type: 'setActiveGroup', groupId: rootBranch(start).id }), 'unknown-group');
  });
});

describe('setSizes', () => {
  it('cambia los pesos de los hijos de una rama', () => {
    const start = columns();

    const state = applyCommand(start, { type: 'setSizes', branchId: rootBranch(start).id, sizes: [100, 0, 300.5] });

    expect(rootBranch(state).sizes).toEqual([100, 0, 300.5]);
    expect(rootBranch(state).children).toEqual(rootBranch(start).children);
    expect(problems(state)).toEqual([]);
  });

  it('con los mismos pesos devuelve el mismo estado', () => {
    const start = columns();

    expect(applyCommand(start, { type: 'setSizes', branchId: rootBranch(start).id, sizes: [1, 0.5, 0.5] })).toBe(
      start,
    );
  });

  it.each([
    ['menos pesos que hijos', [1, 1]],
    ['más pesos que hijos', [1, 1, 1, 1]],
    ['un peso negativo', [1, -1, 1]],
    ['un peso que no es finito', [1, Infinity, 1]],
    ['un peso que no es un número', [1, '1', 1]],
    ['algo que no es una lista', 3],
  ])('rechaza %s', (_, sizes) => {
    const start = columns();

    expectError(
      () => applyCommand(start, { type: 'setSizes', branchId: rootBranch(start).id, sizes: /** @type {any} */ (sizes) }),
      'invalid-command',
    );
  });

  it('rechaza una rama que no existe', () => {
    const start = columns();

    expectError(() => applyCommand(start, { type: 'setSizes', branchId: 'z', sizes: [1, 1, 1] }), 'unknown-branch');
    expectError(
      () => applyCommand(start, { type: 'setSizes', branchId: groupOf(start, 'a'), sizes: [1] }),
      'unknown-branch',
    );
  });
});

describe('updatePanel', () => {
  /** @returns {LayoutState} */
  const withMap = () =>
    place(
      build({ type: 'addPanel', panel: { id: 'mapa', component: 'map', title: 'Mapa', params: { zoom: 4 } } }),
      'lista',
      'left',
      'mapa',
    );

  it('cambia las propiedades indicadas y conserva las demás', () => {
    const params = { zoom: 9 };

    const state = applyCommand(withMap(), { type: 'updatePanel', panelId: 'mapa', changes: { title: 'Zona', params } });

    expect(findPanel(state, 'mapa')?.panel).toEqual({ id: 'mapa', component: 'map', title: 'Zona', params });
    expect(findPanel(state, 'mapa')?.panel.params).toBe(params);
    expect(problems(state)).toEqual([]);
  });

  it('una propiedad con valor undefined se quita', () => {
    const state = applyCommand(withMap(), { type: 'updatePanel', panelId: 'mapa', changes: { title: undefined } });

    expect(findPanel(state, 'mapa')?.panel).toEqual({ id: 'mapa', component: 'map', params: { zoom: 4 } });
  });

  it('no cambia el foco ni los demás grupos', () => {
    const start = withMap();

    const state = applyCommand(start, { type: 'updatePanel', panelId: 'mapa', changes: { title: 'Zona' } });

    expect(sketch(state)).toBe(sketch(start));
    expect(findPanel(state, 'lista')?.group).toBe(findPanel(start, 'lista')?.group);
  });

  it('si no cambia nada, devuelve el mismo estado', () => {
    const start = withMap();

    expect(applyCommand(start, { type: 'updatePanel', panelId: 'mapa', changes: { title: 'Mapa' } })).toBe(start);
    expect(applyCommand(start, { type: 'updatePanel', panelId: 'mapa', changes: {} })).toBe(start);
  });

  it('rechaza cambiar el id, propiedades desconocidas y paneles que no existen', () => {
    const start = withMap();
    /** @param {any} changes */
    const update = (changes) => () => applyCommand(start, { type: 'updatePanel', panelId: 'mapa', changes });

    expectError(update({ id: 'otro' }), 'invalid-command');
    expectError(update({ tittle: 'Zona' }), 'invalid-command');
    expectError(update({ title: 7 }), 'invalid-command');
    expectError(update(undefined), 'invalid-command');
    expectError(() => applyCommand(start, { type: 'updatePanel', panelId: 'z', changes: {} }), 'unknown-panel');
  });
});

describe('updateGroup', () => {
  /** `H[(a b*) >(c*)]`, con el grupo de `a` y `b` sin cabecera. */
  const headless = () => {
    const start = twoTabs();
    return applyCommand(start, { type: 'updateGroup', groupId: groupOf(start, 'a'), changes: { header: 'none' } });
  };

  it('cambia la cabecera del grupo y conserva sus paneles y el foco', () => {
    const start = twoTabs();

    const state = applyCommand(start, {
      type: 'updateGroup',
      groupId: groupOf(start, 'a'),
      changes: { header: 'none' },
    });

    expect(findPanel(state, 'a')?.group.header).toBe('none');
    expect(sketch(state)).toBe(sketch(start));
    expect(findPanel(state, 'c')?.group).toBe(findPanel(start, 'c')?.group);
    expect(problems(state)).toEqual([]);
  });

  it('una opción con valor undefined se quita', () => {
    const start = headless();

    const state = applyCommand(start, {
      type: 'updateGroup',
      groupId: groupOf(start, 'a'),
      changes: { header: undefined },
    });

    expect(findPanel(state, 'a')?.group).not.toHaveProperty('header');
    expect(problems(state)).toEqual([]);
  });

  it('si no cambia nada, devuelve el mismo estado', () => {
    const start = headless();
    const groupId = groupOf(start, 'a');

    expect(applyCommand(start, { type: 'updateGroup', groupId, changes: { header: 'none' } })).toBe(start);
    expect(applyCommand(start, { type: 'updateGroup', groupId, changes: {} })).toBe(start);
  });

  /** @type {[string, LayoutCommand][]} */
  const keeping = [
    ['addPanel', { type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'g1' } }],
    ['removePanel', { type: 'removePanel', panelId: 'b' }],
    ['movePanel dentro del grupo', { type: 'movePanel', panelId: 'b', target: { groupId: 'g1', index: 0 } }],
    ['movePanel desde otro grupo', { type: 'movePanel', panelId: 'c', target: { groupId: 'g1' } }],
    ['updatePanel', { type: 'updatePanel', panelId: 'a', changes: { title: 'A' } }],
    ['setActivePanel', { type: 'setActivePanel', panelId: 'a' }],
    ['moveGroup', { type: 'moveGroup', groupId: 'g1', target: { position: 'bottom' } }],
    ['moveGroup desde otro grupo', { type: 'moveGroup', groupId: 'g2', target: { groupId: 'g1' } }],
  ];

  it.each(keeping)('%s conserva las opciones del grupo', (_name, command) => {
    const start = headless();
    expect([groupOf(start, 'a'), groupOf(start, 'c')]).toEqual(['g1', 'g2']);

    const state = applyCommand(start, command);

    expect(state).not.toBe(start);
    expect(findPanel(state, 'a')?.group.header).toBe('none');
    expect(problems(state)).toEqual([]);
  });

  it('un grupo nuevo no hereda las opciones del grupo que divide', () => {
    const state = place(headless(), 'x', 'bottom', 'a');

    expect(findPanel(state, 'x')?.group).not.toHaveProperty('header');
    expect(findPanel(state, 'a')?.group.header).toBe('none');
  });

  it('al fundirse en otro grupo, mandan las opciones del destino', () => {
    const start = headless();

    const state = applyCommand(start, { type: 'moveGroup', groupId: 'g1', target: { groupId: 'g2' } });

    expect(sketch(state)).toBe('>(c a b*)');
    expect(findPanel(state, 'a')?.group).not.toHaveProperty('header');
  });

  it('cambia los límites de tamaño y conserva las demás opciones', () => {
    const start = headless();

    const state = applyCommand(start, {
      type: 'updateGroup',
      groupId: 'g1',
      changes: { minimumWidth: 200, maximumWidth: 200, maximumHeight: 400.5 },
    });

    expect(findPanel(state, 'a')?.group).toMatchObject({
      header: 'none',
      minimumWidth: 200,
      maximumWidth: 200,
      maximumHeight: 400.5,
    });
    expect(findPanel(state, 'a')?.group).not.toHaveProperty('minimumHeight');
    expect(sketch(state)).toBe(sketch(start));
    expect(problems(state)).toEqual([]);
  });

  it('un límite con valor undefined se quita, y con el que ya tenía no cambia nada', () => {
    const start = applyCommand(headless(), {
      type: 'updateGroup',
      groupId: 'g1',
      changes: { minimumWidth: 200, maximumWidth: 300 },
    });

    const state = applyCommand(start, { type: 'updateGroup', groupId: 'g1', changes: { maximumWidth: undefined } });

    expect(findPanel(state, 'a')?.group).toMatchObject({ header: 'none', minimumWidth: 200 });
    expect(findPanel(state, 'a')?.group).not.toHaveProperty('maximumWidth');
    expect(applyCommand(start, { type: 'updateGroup', groupId: 'g1', changes: { minimumWidth: 200 } })).toBe(start);
  });

  it('los límites acompañan al grupo cuando se mueve o se intercambia', () => {
    const start = applyCommand(twoTabs(), {
      type: 'updateGroup',
      groupId: 'g1',
      changes: { minimumWidth: 200, maximumHeight: 300 },
    });

    const moved = applyCommand(start, { type: 'moveGroup', groupId: 'g1', target: { position: 'bottom' } });
    const swapped = applyCommand(start, { type: 'swapGroups', groupId: 'g1', withGroupId: 'g2' });

    for (const state of [moved, swapped]) {
      expect(state).not.toBe(start);
      expect(findPanel(state, 'a')?.group).toMatchObject({ minimumWidth: 200, maximumHeight: 300 });
      expect(findPanel(state, 'c')?.group).not.toHaveProperty('minimumWidth');
    }
  });

  it.each([
    ['un límite negativo', { minimumWidth: -1 }],
    ['un límite que no es finito', { maximumHeight: Infinity }],
    ['un límite que no es un número', { minimumHeight: '80' }],
    ['un mínimo mayor que su máximo', { minimumWidth: 300, maximumWidth: 200 }],
    ['un máximo por debajo del mínimo que el grupo ya tenía', { maximumHeight: 100 }],
  ])('rechaza %s', (_, changes) => {
    const start = applyCommand(twoTabs(), { type: 'updateGroup', groupId: 'g1', changes: { minimumHeight: 150 } });

    expectError(
      () => applyCommand(start, { type: 'updateGroup', groupId: 'g1', changes: /** @type {any} */ (changes) }),
      'invalid-command',
    );
  });

  it('rechaza opciones desconocidas o mal formadas y grupos que no existen', () => {
    const start = twoTabs();
    const groupId = groupOf(start, 'a');
    /** @param {any} changes */
    const update = (changes) => () => applyCommand(start, { type: 'updateGroup', groupId, changes });

    expectError(update({ heder: 'none' }), 'invalid-command');
    expectError(update({ header: 7 }), 'invalid-command');
    expectError(update({ header: '' }), 'invalid-command');
    expectError(update(undefined), 'invalid-command');
    expectError(() => applyCommand(start, { type: 'updateGroup', groupId: 'z', changes: {} }), 'unknown-group');
  });
});

describe('applyCommand', () => {
  it('rechaza un comando desconocido o que no es un objeto', () => {
    expectError(() => applyCommand(EMPTY_LAYOUT, /** @type {any} */ ({ type: 'explotar' })), 'invalid-command');
    expectError(() => applyCommand(EMPTY_LAYOUT, /** @type {any} */ (null)), 'invalid-command');
    expectError(() => applyCommand(EMPTY_LAYOUT, /** @type {any} */ ('addPanel')), 'invalid-command');
  });

  it('un comando rechazado no cambia el estado', () => {
    const start = columns();
    const before = sketch(start);

    expect(() => applyCommand(start, add('a'))).toThrow(LayoutError);

    expect(sketch(start)).toBe(before);
  });

  it('tras 3000 comandos pseudoaleatorios el layout sigue cumpliendo sus reglas', () => {
    const random = createRandom(2026);
    let state = EMPTY_LAYOUT;

    for (let run = 0; run < 3000; run++) {
      const { command, panelIds } = randomCommand(state, random, run);
      const context = `${run}: ${JSON.stringify(command)} sobre ${sketch(state)}`;

      state = applyCommand(state, command);

      expect(problems(state), context).toEqual([]);
      expect(
        getPanels(state)
          .map((panel) => panel.id)
          .sort(),
        context,
      ).toEqual(panelIds.sort());
    }

    expect(state.nextId).toBeGreaterThan(300);
  });
});
