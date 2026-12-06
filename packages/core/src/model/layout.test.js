import { describe, expect, it } from 'vitest';
import {
  EMPTY_LAYOUT,
  LayoutError,
  createBranch,
  createGroup,
  createIdSource,
  createPanel,
  createState,
  diffPanels,
  findBranch,
  findGroup,
  findPanel,
  getActiveGroup,
  getActivePanel,
  getGroups,
  getPanels,
  indexLayout,
  isSize,
} from './layout.js';

/** @typedef {import('./layout.js').BranchNode} BranchNode */
/** @typedef {import('./layout.js').LayoutNode} LayoutNode */
/** @typedef {import('./layout.js').Orientation} Orientation */

const noId = () => {
  throw new Error('No se esperaba generar un id');
};

/** @param {string} id */
const panel = (id) => createPanel({ id }, noId, 'invalid-layout');

/**
 * @param {string} id
 * @param {...string} panelIds El primero es el activo.
 */
const group = (id, ...panelIds) => createGroup(id, panelIds.map(panel), panelIds[0]);

/**
 * @param {string} id
 * @param {Orientation} orientation
 * @param {(LayoutNode | null)[]} children
 * @param {number[]} [sizes]
 */
const branch = (id, orientation, children, sizes = children.map(() => 1)) =>
  createBranch(id, orientation, children, sizes);

/**
 * Columna izquierda (a, b) | columna central con c encima de d | columna derecha (e).
 */
function sampleState() {
  const left = group('g1', 'a', 'b');
  const top = group('g2', 'c');
  const bottom = group('g3', 'd');
  const right = group('g4', 'e');
  const center = branch('b1', 'vertical', [top, bottom], [300, 100]);
  const root = branch('b2', 'horizontal', [left, center, right], [200, 600, 200]);
  return { state: createState(root, 'g3', 10), left, top, bottom, right, center, root };
}

describe('createPanel', () => {
  it('devuelve una copia inmutable con las propiedades conocidas', () => {
    const params = { cameraId: 7 };
    const data = { id: 'cam', component: 'camera', title: 'Cámara 7', params };

    const result = createPanel(data, noId, 'invalid-command');

    expect(result).toEqual(data);
    expect(result).not.toBe(data);
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.params).toBe(params);
  });

  it('no añade las propiedades opcionales que no vienen', () => {
    expect(Object.keys(createPanel({ id: 'a', title: undefined }, noId, 'invalid-command'))).toEqual(['id']);
  });

  it('genera el id si no viene', () => {
    expect(createPanel({ title: 'Mapa' }, () => 'p7', 'invalid-command')).toEqual({ id: 'p7', title: 'Mapa' });
  });

  it.each([
    ['algo que no es un objeto', 'mapa'],
    ['un array', []],
    ['null', null],
    ['un id vacío', { id: '' }],
    ['un id que no es texto', { id: 7 }],
    ['un component que no es texto', { id: 'a', component: 3 }],
    ['un title que no es texto', { id: 'a', title: {} }],
    ['una propiedad desconocida', { id: 'a', tittle: 'Mapa' }],
  ])('rechaza %s con el código indicado', (_, data) => {
    const create = () => createPanel(data, noId, 'invalid-layout');

    expect(create).toThrow(LayoutError);
    expect(create).toThrow(expect.objectContaining({ code: 'invalid-layout' }));
  });
});

describe('createGroup', () => {
  it('crea un grupo inmutable', () => {
    const panels = [panel('a'), panel('b')];

    const result = createGroup('g1', panels, 'b');

    expect(result).toEqual({ type: 'group', id: 'g1', panels, activePanelId: 'b' });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.panels)).toBe(true);
    expect(result.panels).not.toBe(panels);
  });

  it('comparte la lista de paneles si ya es inmutable', () => {
    const first = group('g1', 'a', 'b');

    expect(createGroup('g1', first.panels, 'b').panels).toBe(first.panels);
  });
});

describe('createBranch', () => {
  it('crea una rama inmutable', () => {
    const children = [group('g1', 'a'), group('g2', 'b')];

    const result = /** @type {BranchNode} */ (createBranch('b1', 'horizontal', children, [300, 100]));

    expect(result).toEqual({ type: 'branch', id: 'b1', orientation: 'horizontal', children, sizes: [300, 100] });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.children)).toBe(true);
    expect(Object.isFrozen(result.sizes)).toBe(true);
  });

  it('descarta los hijos null junto con su peso', () => {
    const a = group('g1', 'a');
    const c = group('g3', 'c');

    const result = /** @type {BranchNode} */ (createBranch('b1', 'horizontal', [a, null, c], [100, 200, 300]));

    expect(result.children).toEqual([a, c]);
    expect(result.sizes).toEqual([100, 300]);
  });

  it('con un solo hijo devuelve ese hijo', () => {
    const a = group('g1', 'a');

    expect(createBranch('b1', 'horizontal', [null, a], [1, 1])).toBe(a);
  });

  it('sin hijos devuelve null', () => {
    expect(createBranch('b1', 'horizontal', [null, null], [1, 1])).toBeNull();
    expect(createBranch('b1', 'horizontal', [], [])).toBeNull();
  });

  it('absorbe a un hijo con su misma orientación y reparte su peso', () => {
    const a = group('g1', 'a');
    const b = group('g2', 'b');
    const c = group('g3', 'c');
    const inner = branch('b1', 'horizontal', [b, c], [1, 3]);

    const result = /** @type {BranchNode} */ (createBranch('b2', 'horizontal', [a, inner], [100, 300]));

    expect(result.id).toBe('b2');
    expect(result.children).toEqual([a, b, c]);
    expect(result.sizes).toEqual([100, 75, 225]);
  });

  it('si los pesos del hijo absorbido son cero, reparte a partes iguales', () => {
    const inner = branch('b1', 'vertical', [group('g2', 'b'), group('g3', 'c')], [0, 0]);

    const result = /** @type {BranchNode} */ (
      createBranch('b2', 'vertical', [group('g1', 'a'), inner], [100, 300])
    );

    expect(result.sizes).toEqual([100, 150, 150]);
  });

  it('conserva a un hijo con la otra orientación', () => {
    const inner = branch('b1', 'vertical', [group('g2', 'b'), group('g3', 'c')]);

    const result = /** @type {BranchNode} */ (createBranch('b2', 'horizontal', [group('g1', 'a'), inner], [1, 2]));

    expect(result.children[1]).toBe(inner);
  });

  it('si al quedar un solo hijo este es una rama, la devuelve tal cual', () => {
    const inner = branch('b1', 'vertical', [group('g2', 'b'), group('g3', 'c')]);

    expect(createBranch('b2', 'horizontal', [null, inner], [1, 2])).toBe(inner);
  });
});

describe('createState', () => {
  it('crea un estado inmutable', () => {
    const { state, root } = sampleState();

    expect(state).toEqual({ root, windows: [], activeGroupId: 'g3', maximizedGroupId: null, nextId: 10 });
    expect(Object.isFrozen(state)).toBe(true);
  });

  it('si el grupo activo no existe, usa el primero', () => {
    const { root } = sampleState();

    expect(createState(root, 'no-existe', 1).activeGroupId).toBe('g1');
    expect(createState(root, null, 1).activeGroupId).toBe('g1');
  });

  it('una rama no puede ser el grupo activo', () => {
    const { root } = sampleState();

    expect(createState(root, 'b1', 1).activeGroupId).toBe('g1');
  });

  it('sin árbol no hay grupo activo', () => {
    expect(createState(null, 'g1', 5, [], 'g1')).toEqual({
      root: null,
      windows: [],
      activeGroupId: null,
      maximizedGroupId: null,
      nextId: 5,
    });
  });

  it('EMPTY_LAYOUT es un layout sin paneles', () => {
    expect(EMPTY_LAYOUT).toEqual({
      root: null,
      windows: [],
      activeGroupId: null,
      maximizedGroupId: null,
      nextId: 1,
    });
    expect(Object.isFrozen(EMPTY_LAYOUT)).toBe(true);
  });
});

describe('createIdSource', () => {
  it('genera ids consecutivos con un solo contador', () => {
    const ids = createIdSource(4, () => false, () => false);

    expect([ids.node('g'), ids.panel(), ids.node('b')]).toEqual(['g4', 'p5', 'b6']);
    expect(ids.next()).toBe(7);
  });

  it('salta los ids que ya están en uso', () => {
    const ids = createIdSource(1, (id) => id === 'g1' || id === 'g2', (id) => id === 'p3');

    expect(ids.node('g')).toBe('g3');
    expect(ids.panel()).toBe('p4');
  });

  it('los paneles y los nodos no comparten ids en uso', () => {
    const ids = createIdSource(1, () => false, (id) => id === 'p1');

    expect(ids.node('g')).toBe('g1');
  });
});

describe('isSize', () => {
  it('acepta números finitos que no sean negativos', () => {
    expect([0, 1, 0.5, 1200].every(isSize)).toBe(true);
  });

  it('rechaza lo demás', () => {
    expect([-1, NaN, Infinity, '10', null, undefined].some(isSize)).toBe(false);
  });
});

describe('búsquedas', () => {
  it('findGroup encuentra un grupo por su id', () => {
    const { state, bottom } = sampleState();

    expect(findGroup(state, 'g3')).toBe(bottom);
  });

  it('findGroup no devuelve ramas ni ids desconocidos', () => {
    const { state } = sampleState();

    expect(findGroup(state, 'b1')).toBeUndefined();
    expect(findGroup(state, 'no-existe')).toBeUndefined();
  });

  it('findBranch encuentra una rama por su id', () => {
    const { state, center } = sampleState();

    expect(findBranch(state, 'b1')).toBe(center);
    expect(findBranch(state, 'g1')).toBeUndefined();
  });

  it('findPanel dice en qué grupo y en qué posición está el panel', () => {
    const { state, left } = sampleState();

    expect(findPanel(state, 'b')).toEqual({ panel: left.panels[1], group: left, index: 1 });
    expect(findPanel(state, 'no-existe')).toBeUndefined();
  });

  it('getGroups devuelve los grupos en orden de lectura', () => {
    const { state } = sampleState();

    expect(getGroups(state).map((item) => item.id)).toEqual(['g1', 'g2', 'g3', 'g4']);
  });

  it('getPanels devuelve todos los paneles', () => {
    const { state } = sampleState();

    expect(getPanels(state).map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('getActiveGroup y getActivePanel devuelven el grupo con el foco y su panel a la vista', () => {
    const { root, left, bottom } = sampleState();

    expect(getActiveGroup(createState(root, 'g3', 10))).toBe(bottom);
    expect(getActivePanel(createState(root, 'g3', 10))).toBe(bottom.panels[0]);
    expect(getActivePanel(createState(root, 'g1', 10))).toBe(left.panels[0]);
  });

  it('en un layout vacío no encuentran nada', () => {
    expect(findGroup(EMPTY_LAYOUT, 'g1')).toBeUndefined();
    expect(findBranch(EMPTY_LAYOUT, 'b1')).toBeUndefined();
    expect(findPanel(EMPTY_LAYOUT, 'a')).toBeUndefined();
    expect(getGroups(EMPTY_LAYOUT)).toEqual([]);
    expect(getPanels(EMPTY_LAYOUT)).toEqual([]);
    expect(getActiveGroup(EMPTY_LAYOUT)).toBeUndefined();
    expect(getActivePanel(EMPTY_LAYOUT)).toBeUndefined();
  });

  it('el índice de un árbol se calcula una sola vez', () => {
    const { root } = sampleState();
    const tree = /** @type {LayoutNode} */ (root);

    expect(indexLayout(tree)).toBe(indexLayout(tree));
  });

  it('el índice sabe qué rama contiene a cada nodo', () => {
    const { root, center } = sampleState();
    const { parents } = indexLayout(/** @type {LayoutNode} */ (root));

    expect(parents.get('g3')).toBe(center);
    expect(parents.get('b1')).toBe(root);
    expect(parents.get('b2')).toBeUndefined();
  });
});

describe('diffPanels', () => {
  /** @param {{ added: { id: string }[], removed: { id: string }[] }} diff */
  const ids = ({ added, removed }) => ({ added: added.map((item) => item.id), removed: removed.map((item) => item.id) });

  it('dice qué paneles aparecen y cuáles desaparecen', () => {
    const { state } = sampleState();
    const next = createState(
      branch('b2', 'horizontal', [group('g1', 'b', 'x'), group('g4', 'e', 'c'), group('g5', 'y')]),
      'g1',
      10,
    );

    expect(ids(diffPanels(state, next))).toEqual({ added: ['x', 'y'], removed: ['a', 'd'] });
  });

  it('un panel que cambia de grupo o de contenido no aparece ni desaparece', () => {
    const { state } = sampleState();
    const titled = createPanel({ id: 'a', title: 'A' }, noId, 'invalid-layout');
    const next = createState(createGroup('g9', [panel('e'), titled, panel('b'), panel('c'), panel('d')], 'e'), 'g9', 10);

    expect(diffPanels(state, next)).toEqual({ added: [], removed: [] });
  });

  it('con el mismo árbol no hay cambios', () => {
    const { state, root } = sampleState();

    expect(diffPanels(state, createState(root, 'g1', 11))).toEqual({ added: [], removed: [] });
  });

  it('desde un layout vacío aparecen todos, y hacia él desaparecen todos', () => {
    const { state } = sampleState();

    expect(ids(diffPanels(EMPTY_LAYOUT, state))).toEqual({ added: ['a', 'b', 'c', 'd', 'e'], removed: [] });
    expect(ids(diffPanels(state, EMPTY_LAYOUT))).toEqual({ added: [], removed: ['a', 'b', 'c', 'd', 'e'] });
  });
});
