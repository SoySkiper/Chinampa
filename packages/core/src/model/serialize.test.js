import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands.js';
import { EMPTY_LAYOUT, LayoutError, findPanel, getGroups, getPanels } from './layout.js';
import { LAYOUT_VERSION, deserializeLayout, serializeLayout } from './serialize.js';
import { build, createRandom, problems, randomCommand, rootBranch, sketch } from './testing.js';

/** @typedef {import('./layout.js').LayoutErrorCode} LayoutErrorCode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */

/**
 * Guarda el estado como texto JSON y lo vuelve a cargar.
 *
 * @param {LayoutState} state
 */
const roundTrip = (state) => deserializeLayout(JSON.parse(JSON.stringify(serializeLayout(state))));

/** `H[(lista*) V[(mapa*) >(detalle camara*)]]` */
function sample() {
  let state = build({ type: 'addPanel', panel: { id: 'lista', title: 'Lista' } });
  state = applyCommand(state, {
    type: 'addPanel',
    panel: { id: 'mapa', component: 'map', params: { center: { lat: 19.4, lng: -99.1 }, zoom: 11 } },
    target: { groupId: getGroups(state)[0].id, position: 'right' },
  });
  state = applyCommand(state, {
    type: 'addPanel',
    panel: { id: 'detalle' },
    target: { groupId: getGroups(state)[1].id, position: 'bottom' },
  });
  state = applyCommand(state, { type: 'addPanel', panel: { id: 'camara', component: 'camera' } });
  return applyCommand(state, { type: 'setSizes', branchId: rootBranch(state).id, sizes: [240, 720] });
}

const group = (/** @type {string[]} */ ...panelIds) => ({
  type: 'group',
  panels: panelIds.map((id) => ({ id })),
});

describe('serializeLayout', () => {
  it('añade la versión del formato al estado, sin copiar el árbol', () => {
    const state = sample();

    const saved = serializeLayout(state);

    expect(saved).toEqual({ version: 1, root: state.root, activeGroupId: state.activeGroupId, nextId: state.nextId });
    expect(saved.root).toBe(state.root);
    expect(LAYOUT_VERSION).toBe(1);
  });

  it('un layout vacío se guarda sin árbol', () => {
    expect(serializeLayout(EMPTY_LAYOUT)).toEqual({ version: 1, root: null, activeGroupId: null, nextId: 1 });
  });
});

describe('deserializeLayout', () => {
  it('recupera el mismo estado después de pasar por JSON', () => {
    const state = sample();

    const loaded = roundTrip(state);

    expect(sketch(loaded)).toBe('H[(lista*) V[(mapa*) >(detalle camara*)]]');
    expect(loaded).toEqual(state);
    expect(problems(loaded)).toEqual([]);
  });

  it('recupera el mismo estado tras cada uno de 500 comandos pseudoaleatorios', () => {
    const random = createRandom(7);
    let state = EMPTY_LAYOUT;

    for (let run = 0; run < 500; run++) {
      state = applyCommand(state, randomCommand(state, random, run).command);

      const loaded = roundTrip(state);

      expect(loaded, `${run}: ${sketch(state)}`).toEqual(state);
      expect(problems(loaded), `${run}: ${sketch(state)}`).toEqual([]);
    }
  });

  it('sin árbol devuelve un layout vacío', () => {
    expect(deserializeLayout({ version: 1 })).toEqual(EMPTY_LAYOUT);
    expect(deserializeLayout({ version: 1, root: null, activeGroupId: 'g1', nextId: 8 })).toEqual({
      root: null,
      windows: [],
      activeGroupId: null,
      maximizedGroupId: null,
      nextId: 8,
    });
  });

  it('acepta un layout escrito a mano, sin ids, pesos ni foco', () => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [
          group('lista'),
          { type: 'group', panels: [{ id: 'mapa', component: 'map' }, { id: 'detalle' }], activePanelId: 'detalle' },
        ],
      },
    });

    expect(sketch(state)).toBe('H[>(lista*) (mapa detalle*)]');
    expect(rootBranch(state).sizes).toEqual([1, 1]);
    expect(rootBranch(state).id).toBe('b1');
    expect(getGroups(state).map((item) => item.id)).toEqual(['g2', 'g3']);
    expect(state.nextId).toBe(4);
    expect(problems(state)).toEqual([]);
  });

  it('genera el id de los paneles que no lo traen', () => {
    const state = deserializeLayout({ version: 1, root: { type: 'group', panels: [{ title: 'Uno' }, { id: 'p2' }] } });

    expect(getPanels(state)).toEqual([{ id: 'p3', title: 'Uno' }, { id: 'p2' }]);
  });

  it('los ids generados no coinciden con los que vienen escritos más abajo', () => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [
          group('a'),
          { type: 'branch', id: 'b1', orientation: 'vertical', children: [group('b'), { ...group('c'), id: 'g2' }] },
        ],
      },
    });

    expect(rootBranch(state).id).toBe('b2');
    expect(getGroups(state).map((item) => item.id)).toEqual(['g3', 'g4', 'g2']);
    expect(problems(state)).toEqual([]);
  });

  it('después de cargar, los comandos no repiten ids aunque nextId venga mal', () => {
    const loaded = deserializeLayout({ version: 1, nextId: 1, root: { ...group('a'), id: 'g1' } });

    const state = applyCommand(loaded, { type: 'addPanel', panel: {}, target: { groupId: 'g1', position: 'right' } });

    expect(problems(state)).toEqual([]);
    expect(getGroups(state).map((item) => item.id)).toEqual(['g1', 'g2']);
  });

  it.each([[0], [-3], [1.5], ['7'], [null]])('con nextId %s empieza a contar desde 1', (nextId) => {
    expect(deserializeLayout({ version: 1, nextId, root: { ...group('a'), id: 'grupo' } }).nextId).toBe(1);
  });

  it('una rama con un solo hijo se sustituye por ese hijo', () => {
    const state = deserializeLayout({
      version: 1,
      root: { type: 'branch', orientation: 'vertical', children: [group('a', 'b')] },
    });

    expect(sketch(state)).toBe('>(a* b)');
  });

  it('una rama dentro de otra con su misma orientación se funde con ella', () => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        sizes: [100, 300],
        children: [
          group('a'),
          { type: 'branch', orientation: 'horizontal', sizes: [1, 3], children: [group('b'), group('c')] },
        ],
      },
    });

    expect(sketch(state)).toBe('H[>(a*) (b*) (c*)]');
    expect(rootBranch(state).sizes).toEqual([100, 75, 225]);
    expect(problems(state)).toEqual([]);
  });

  it('descarta los grupos sin paneles y las ramas que se quedan vacías', () => {
    const state = deserializeLayout({
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [group(), group('a'), { type: 'branch', orientation: 'vertical', children: [group(), group()] }],
      },
    });

    expect(sketch(state)).toBe('>(a*)');
    expect(sketch(deserializeLayout({ version: 1, root: group() }))).toBe('vacío');
  });

  it('si el panel a la vista o el grupo con el foco no existen, usa los primeros', () => {
    const state = deserializeLayout({
      version: 1,
      activeGroupId: 'no-existe',
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [{ ...group('a', 'b'), activePanelId: 'no-existe' }, group('c')],
      },
    });

    expect(sketch(state)).toBe('H[>(a* b) (c*)]');
  });

  it('respeta el grupo con el foco si existe', () => {
    const state = deserializeLayout({
      version: 1,
      activeGroupId: 'derecha',
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [group('a'), { ...group('b'), id: 'derecha' }],
      },
    });

    expect(sketch(state)).toBe('H[(a*) >(b*)]');
  });

  it('conserva la cabecera de cada grupo', () => {
    const start = sample();
    const state = applyCommand(start, {
      type: 'updateGroup',
      groupId: getGroups(start)[1].id,
      changes: { header: 'none' },
    });

    const loaded = roundTrip(state);

    expect(getGroups(loaded).map((item) => item.header)).toEqual([undefined, 'none', undefined]);
    expect(loaded).toEqual(state);
  });

  it('acepta la cabecera en un grupo escrito a mano', () => {
    const state = deserializeLayout({ version: 1, root: { ...group('a'), header: 'none' } });

    expect(getGroups(state)[0].header).toBe('none');
    expect(problems(state)).toEqual([]);
  });

  it('conserva los límites de tamaño de cada grupo', () => {
    const start = sample();
    const state = applyCommand(start, {
      type: 'updateGroup',
      groupId: getGroups(start)[1].id,
      changes: { minimumWidth: 120, maximumWidth: 120, minimumHeight: 0 },
    });

    const loaded = roundTrip(state);

    expect(getGroups(loaded)[1]).toMatchObject({ minimumWidth: 120, maximumWidth: 120, minimumHeight: 0 });
    expect(getGroups(loaded)[0]).not.toHaveProperty('minimumWidth');
    expect(loaded).toEqual(state);
  });

  it('acepta los límites de tamaño en un grupo escrito a mano', () => {
    const state = deserializeLayout({ version: 1, root: { ...group('a'), minimumWidth: 200, maximumHeight: 300 } });

    expect(getGroups(state)[0]).toMatchObject({ minimumWidth: 200, maximumHeight: 300 });
    expect(problems(state)).toEqual([]);
  });

  it('el resultado es inmutable aunque los datos de entrada no lo sean', () => {
    const data = { version: 1, root: { type: 'group', id: 'g1', panels: [{ id: 'a' }] } };

    const state = deserializeLayout(data);
    data.root.panels.push({ id: 'b' });

    expect(sketch(state)).toBe('>(a*)');
    expect(problems(state)).toEqual([]);
  });

  /** @type {[string, unknown, LayoutErrorCode][]} */
  const rejected = [
    ['algo que no es un objeto', 'layout', 'invalid-layout'],
    ['null', null, 'invalid-layout'],
    ['un layout sin versión', { root: null }, 'invalid-layout'],
    ['una versión que no conoce', { version: 2, root: null }, 'invalid-layout'],
    ['un nodo que no es un objeto', { version: 1, root: 'g1' }, 'invalid-layout'],
    ['un tipo de nodo desconocido', { version: 1, root: { type: 'tabs', panels: [] } }, 'invalid-layout'],
    ['un id de nodo que no es texto', { version: 1, root: { ...group('a'), id: 7 } }, 'invalid-layout'],
    ['una cabecera que no es texto', { version: 1, root: { ...group('a'), header: false } }, 'invalid-layout'],
    ['un límite de tamaño negativo', { version: 1, root: { ...group('a'), minimumWidth: -5 } }, 'invalid-layout'],
    [
      'un tamaño mínimo mayor que su máximo',
      { version: 1, root: { ...group('a'), minimumHeight: 300, maximumHeight: 100 } },
      'invalid-layout',
    ],
    ['un id de nodo vacío', { version: 1, root: { ...group('a'), id: '' } }, 'invalid-layout'],
    ['un grupo sin lista de paneles', { version: 1, root: { type: 'group' } }, 'invalid-layout'],
    ['un panel mal formado', { version: 1, root: { type: 'group', panels: [{ id: 'a', title: 3 }] } }, 'invalid-layout'],
    ['dos paneles con el mismo id', { version: 1, root: group('a', 'a') }, 'duplicate-id'],
    [
      'dos paneles con el mismo id en grupos distintos',
      { version: 1, root: { type: 'branch', orientation: 'vertical', children: [group('a'), group('a')] } },
      'duplicate-id',
    ],
    [
      'dos nodos con el mismo id',
      {
        version: 1,
        root: {
          type: 'branch',
          orientation: 'vertical',
          children: [
            { ...group('a'), id: 'g1' },
            { ...group('b'), id: 'g1' },
          ],
        },
      },
      'duplicate-id',
    ],
    [
      'una orientación desconocida',
      { version: 1, root: { type: 'branch', orientation: 'diagonal', children: [group('a'), group('b')] } },
      'invalid-layout',
    ],
    ['una rama sin lista de hijos', { version: 1, root: { type: 'branch', orientation: 'vertical' } }, 'invalid-layout'],
    [
      'una rama con menos pesos que hijos',
      { version: 1, root: { type: 'branch', orientation: 'vertical', sizes: [1], children: [group('a'), group('b')] } },
      'invalid-layout',
    ],
    [
      'una rama con un peso negativo',
      { version: 1, root: { type: 'branch', orientation: 'vertical', sizes: [1, -1], children: [group('a'), group('b')] } },
      'invalid-layout',
    ],
    [
      'una rama cuyos pesos no son una lista',
      { version: 1, root: { type: 'branch', orientation: 'vertical', sizes: '1 1', children: [group('a'), group('b')] } },
      'invalid-layout',
    ],
  ];

  it.each(rejected)('rechaza %s', (_, data, code) => {
    const load = () => deserializeLayout(data);

    expect(load).toThrow(LayoutError);
    expect(load).toThrow(expect.objectContaining({ code }));
  });
});

describe('comando load', () => {
  it('sustituye el layout entero', () => {
    const saved = serializeLayout(sample());

    const state = applyCommand(build({ type: 'addPanel', panel: { id: 'otro' } }), { type: 'load', layout: saved });

    expect(state).toEqual(sample());
    expect(findPanel(state, 'otro')).toBeUndefined();
  });

  it('acepta un layout escrito a mano', () => {
    const state = applyCommand(EMPTY_LAYOUT, {
      type: 'load',
      layout: { version: 1, root: { type: 'group', panels: [{ id: 'a' }, { id: 'b' }] } },
    });

    expect(sketch(state)).toBe('>(a* b)');
  });

  it('rechaza un layout que no es válido', () => {
    const load = () => applyCommand(sample(), { type: 'load', layout: /** @type {any} */ ({ version: 99 }) });

    expect(load).toThrow(expect.objectContaining({ code: 'invalid-layout' }));
  });
});
