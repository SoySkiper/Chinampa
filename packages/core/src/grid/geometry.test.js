import { describe, expect, it, vi } from 'vitest';
import { applyCommand } from '../model/commands.js';
import { EMPTY_LAYOUT } from '../model/layout.js';
import { deserializeLayout } from '../model/serialize.js';
import { createRandom, randomCommand } from '../model/testing.js';
import { computeLayout, createMeasure } from './geometry.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('../model/layout.js').Orientation} Orientation */
/** @typedef {import('../model/serialize.js').BranchInput} BranchInput */
/** @typedef {import('../model/serialize.js').GroupInput} GroupInput */
/** @typedef {import('./geometry.js').GridLayout} GridLayout */
/** @typedef {import('./geometry.js').GroupLimits} GroupLimits */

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

/** @param {GroupInput | BranchInput} root */
const tree = (root) => /** @type {LayoutNode} */ (deserializeLayout({ version: 1, root }).root);

const noLimits = () => ({});

/**
 * Límites por id de grupo.
 *
 * @param {Record<string, GroupLimits>} limits
 * @returns {(group: GroupNode) => GroupLimits}
 */
const limitsById = (limits) => (node) => limits[node.id] ?? {};

/** @param {GridLayout} layout */
const rects = (layout) => Object.fromEntries(layout.groups);

/** `H[a V[b c] d]` */
const threeColumns = () =>
  tree(
    branch('root', 'horizontal', [group('a'), branch('col', 'vertical', [group('b'), group('c')], [200, 400]), group('d')]),
  );

describe('computeLayout', () => {
  it('un solo grupo ocupa todo el hueco', () => {
    const layout = computeLayout(tree(group('a')), 800, 600, noLimits);

    expect(rects(layout)).toEqual({ a: { x: 0, y: 0, width: 800, height: 600 } });
    expect(layout.branches).toEqual([]);
    expect(layout.sashes).toEqual([]);
  });

  it('una rama horizontal reparte el ancho según los pesos', () => {
    const layout = computeLayout(tree(branch('root', 'horizontal', [group('a'), group('b')], [1, 3])), 800, 600, noLimits);

    expect(rects(layout)).toEqual({
      a: { x: 0, y: 0, width: 200, height: 600 },
      b: { x: 200, y: 0, width: 600, height: 600 },
    });
  });

  it('una rama vertical reparte el alto según los pesos', () => {
    const layout = computeLayout(tree(branch('root', 'vertical', [group('a'), group('b')], [1, 3])), 800, 600, noLimits);

    expect(rects(layout)).toEqual({
      a: { x: 0, y: 0, width: 800, height: 150 },
      b: { x: 0, y: 150, width: 800, height: 450 },
    });
  });

  it('las ramas anidadas reparten el hueco que les toca', () => {
    const root = tree(
      branch(
        'root',
        'horizontal',
        [group('a'), branch('col', 'vertical', [group('b'), group('c')], [400, 200])],
        [240, 560],
      ),
    );

    expect(rects(computeLayout(root, 800, 600, noLimits))).toEqual({
      a: { x: 0, y: 0, width: 240, height: 600 },
      b: { x: 240, y: 0, width: 560, height: 400 },
      c: { x: 240, y: 400, width: 560, height: 200 },
    });
  });

  it('los pesos son proporciones: sirven para un hueco de otro tamaño', () => {
    const root = tree(branch('root', 'horizontal', [group('a'), group('b')], [240, 560]));

    const layout = computeLayout(root, 400, 300, noLimits);

    expect(layout.groups.get('a')?.width).toBe(120);
    expect(layout.groups.get('b')?.width).toBe(280);
  });

  it('respeta el ancho mínimo y máximo de un grupo', () => {
    const root = tree(branch('root', 'horizontal', [group('a'), group('b')]));

    const wide = computeLayout(root, 800, 600, limitsById({ a: { minimumWidth: 500 } }));
    const narrow = computeLayout(root, 800, 600, limitsById({ a: { maximumWidth: 100 } }));

    expect([wide.groups.get('a')?.width, wide.groups.get('b')?.width]).toEqual([500, 300]);
    expect([narrow.groups.get('a')?.width, narrow.groups.get('b')?.width]).toEqual([100, 700]);
  });

  it('respeta el alto mínimo y máximo de un grupo', () => {
    const root = tree(branch('root', 'vertical', [group('a'), group('b')]));

    const tall = computeLayout(root, 800, 600, limitsById({ b: { minimumHeight: 450 } }));
    const short = computeLayout(root, 800, 600, limitsById({ b: { maximumHeight: 50 } }));

    expect([tall.groups.get('a')?.height, tall.groups.get('b')?.height]).toEqual([150, 450]);
    expect([short.groups.get('a')?.height, short.groups.get('b')?.height]).toEqual([550, 50]);
  });

  it('el mínimo de un grupo anidado limita a los vecinos de su rama', () => {
    const root = tree(
      branch('root', 'horizontal', [group('a'), branch('col', 'vertical', [group('b'), group('c')])]),
    );

    const layout = computeLayout(root, 400, 600, limitsById({ b: { minimumWidth: 300 } }));

    expect(layout.groups.get('a')?.width).toBe(100);
    expect(layout.groups.get('b')?.width).toBe(300);
    expect(layout.groups.get('c')?.width).toBe(300);
  });

  it('si el hueco no llega a los mínimos, los grupos se quedan en su mínimo', () => {
    const root = tree(branch('root', 'horizontal', [group('a'), group('b')]));

    const layout = computeLayout(root, 400, 600, limitsById({ a: { minimumWidth: 300 }, b: { minimumWidth: 300 } }));

    expect(rects(layout)).toEqual({
      a: { x: 0, y: 0, width: 300, height: 600 },
      b: { x: 300, y: 0, width: 300, height: 600 },
    });
  });

  it('describe el reparto de cada rama', () => {
    const layout = computeLayout(threeColumns(), 900, 600, limitsById({ a: { minimumWidth: 120 } }));

    expect(layout.branches.map((item) => item.branch.id)).toEqual(['root', 'col']);
    expect(layout.branches[0]).toMatchObject({
      rect: { x: 0, y: 0, width: 900, height: 600 },
      sizes: [300, 300, 300],
      limits: [
        { min: 120, max: Infinity },
        { min: 0, max: Infinity },
        { min: 0, max: Infinity },
      ],
    });
    expect(layout.branches[1]).toMatchObject({ rect: { x: 300, y: 0, width: 300, height: 600 }, sizes: [200, 400] });
  });

  it('coloca un sash en cada frontera entre hijos contiguos', () => {
    const layout = computeLayout(threeColumns(), 900, 600, noLimits);

    expect(layout.sashes.map(({ key, index, x, y, length }) => ({ key, index, x, y, length }))).toEqual([
      { key: 'root:a:col', index: 0, x: 300, y: 0, length: 600 },
      { key: 'col:b:c', index: 0, x: 300, y: 200, length: 300 },
      { key: 'root:col:d', index: 1, x: 600, y: 0, length: 600 },
    ]);
    expect(layout.sashes[0].layout).toBe(layout.branches[0]);
    expect(layout.sashes[1].layout).toBe(layout.branches[1]);
  });

  it('en 300 layouts pseudoaleatorios los grupos cubren el hueco sin solaparse', () => {
    const random = createRandom(11);
    let state = EMPTY_LAYOUT;

    for (let run = 0; run < 300; run++) {
      state = applyCommand(state, randomCommand(state, random, run).command);
      if (!state.root) continue;
      const width = 200 + random(1800);
      const height = 200 + random(1200);

      const all = [...computeLayout(state.root, width, height, noLimits).groups.values()];

      const context = `${run}: ${width}×${height} ${JSON.stringify(all)}`;
      let area = 0;
      all.forEach((rect, index) => {
        expect(Object.values(rect).every(Number.isInteger), context).toBe(true);
        expect(rect.x >= 0 && rect.y >= 0, context).toBe(true);
        expect(rect.x + rect.width <= width && rect.y + rect.height <= height, context).toBe(true);
        area += rect.width * rect.height;

        for (const other of all.slice(index + 1)) {
          const apart =
            rect.x + rect.width <= other.x ||
            other.x + other.width <= rect.x ||
            rect.y + rect.height <= other.y ||
            other.y + other.height <= rect.y;
          expect(apart, context).toBe(true);
        }
      });
      expect(area, context).toBe(width * height);
    }
  });
});

describe('createMeasure', () => {
  const column = () => tree(branch('col', 'vertical', [group('b'), group('c')]));

  it('los límites de un grupo salen de su ancho o de su alto, según el eje', () => {
    const measure = createMeasure(() => ({ minimumWidth: 100, maximumWidth: 400, minimumHeight: 50 }));
    const root = tree(group('a'));

    expect(measure(root, 'horizontal')).toEqual({ min: 100, max: 400 });
    expect(measure(root, 'vertical')).toEqual({ min: 50, max: Infinity });
  });

  it('en el eje de la rama, los límites de sus hijos se suman', () => {
    const measure = createMeasure(
      limitsById({ b: { minimumHeight: 100, maximumHeight: 300 }, c: { minimumHeight: 150, maximumHeight: 500 } }),
    );

    expect(measure(column(), 'vertical')).toEqual({ min: 250, max: 800 });
  });

  it('en el otro eje manda el hijo más exigente', () => {
    const measure = createMeasure(
      limitsById({ b: { minimumWidth: 300, maximumWidth: 500 }, c: { minimumWidth: 200, maximumWidth: 400 } }),
    );

    expect(measure(column(), 'horizontal')).toEqual({ min: 300, max: 400 });
  });

  it('un hijo sin máximo deja a la rama sin máximo en su eje', () => {
    const measure = createMeasure(limitsById({ b: { maximumHeight: 300 } }));

    expect(measure(column(), 'vertical')).toEqual({ min: 0, max: Infinity });
  });

  it('consulta los límites de cada grupo una sola vez por eje', () => {
    const getLimits = vi.fn(() => ({}));
    const measure = createMeasure(getLimits);
    const root = threeColumns();

    measure(root, 'horizontal');
    measure(root, 'horizontal');
    measure(root, 'vertical');

    expect(getLimits).toHaveBeenCalledTimes(8);
  });
});
