/**
 * Geometría del grid: qué rectángulo ocupa cada grupo del layout y dónde va
 * cada sash. Funciones puras, sin DOM.
 *
 * Las medidas son píxeles. Con un hueco y unos límites enteros, todos los
 * resultados son enteros.
 */

import { fitSizes } from '../splitview/sizing.js';

/** @typedef {import('../model/layout.js').BranchNode} BranchNode */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('../model/layout.js').Orientation} Orientation */
/** @typedef {import('../splitview/sizing.js').SizeLimits} SizeLimits */

/**
 * @typedef {Object} Rect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * Límites de tamaño de un grupo. Lo que falta no limita.
 *
 * @typedef {Object} GroupLimits
 * @property {number} [minimumWidth] Por defecto, 0.
 * @property {number} [maximumWidth] Por defecto, `Infinity`.
 * @property {number} [minimumHeight] Por defecto, 0.
 * @property {number} [maximumHeight] Por defecto, `Infinity`.
 */

/**
 * Reparto ya calculado del hueco de una rama entre sus hijos.
 *
 * @typedef {Object} BranchLayout
 * @property {BranchNode} branch
 * @property {Rect} rect Hueco de la rama.
 * @property {number[]} sizes Tamaño de cada hijo en el eje de la rama.
 * @property {SizeLimits[]} limits Límites de cada hijo en ese eje.
 */

/**
 * Frontera entre dos hijos contiguos de una rama.
 *
 * @typedef {Object} SashLayout
 * @property {string} key Identifica al sash mientras la rama y los dos hijos
 *   que separa sigan siendo los mismos.
 * @property {BranchLayout} layout Reparto de la rama a la que pertenece.
 * @property {number} index El sash separa el hijo `index` del siguiente.
 * @property {number} x Inicio de la frontera.
 * @property {number} y
 * @property {number} length Largo de la frontera: alto si la rama es
 *   horizontal, ancho si es vertical.
 */

/**
 * @typedef {Object} GridLayout
 * @property {Map<string, Rect>} groups Id de grupo → su rectángulo.
 * @property {BranchLayout[]} branches
 * @property {SashLayout[]} sashes
 */

/** @param {readonly number[]} values */
const sum = (values) => values.reduce((total, value) => total + value, 0);

/**
 * Devuelve una función que calcula los límites de un nodo a lo largo de un
 * eje (`horizontal` es el ancho) y recuerda lo ya calculado.
 *
 * Los límites de una rama salen de los de sus hijos: en su propio eje se
 * suman; en el otro, manda el más exigente.
 *
 * @param {(group: GroupNode) => GroupLimits} getGroupLimits
 * @returns {(node: LayoutNode, axis: Orientation) => SizeLimits}
 */
export function createMeasure(getGroupLimits) {
  /** @type {Map<LayoutNode, Partial<Record<Orientation, SizeLimits>>>} */
  const cache = new Map();

  /**
   * @param {LayoutNode} node
   * @param {Orientation} axis
   * @returns {SizeLimits}
   */
  const measure = (node, axis) => {
    let entry = cache.get(node);
    if (!entry) {
      entry = {};
      cache.set(node, entry);
    }
    const cached = entry[axis];
    if (cached) return cached;

    /** @type {SizeLimits} */
    let result;
    if (node.type === 'group') {
      const limits = getGroupLimits(node);
      result =
        axis === 'horizontal'
          ? { min: limits.minimumWidth ?? 0, max: limits.maximumWidth ?? Infinity }
          : { min: limits.minimumHeight ?? 0, max: limits.maximumHeight ?? Infinity };
    } else {
      const children = node.children.map((child) => measure(child, axis));
      const mins = children.map((limits) => limits.min);
      const maxes = children.map((limits) => limits.max);
      result =
        node.orientation === axis
          ? { min: sum(mins), max: sum(maxes) }
          : { min: Math.max(...mins), max: Math.min(...maxes) };
    }

    entry[axis] = result;
    return result;
  };

  return measure;
}

/**
 * Reparte un hueco de `width` × `height` entre los grupos del árbol, según
 * los pesos de cada rama y los límites de cada grupo.
 *
 * Si el hueco no llega a los mínimos, los grupos se quedan en su mínimo y el
 * layout se sale del hueco.
 *
 * @param {LayoutNode} root
 * @param {number} width
 * @param {number} height
 * @param {(group: GroupNode) => GroupLimits} getGroupLimits
 * @returns {GridLayout}
 */
export function computeLayout(root, width, height, getGroupLimits) {
  const measure = createMeasure(getGroupLimits);
  /** @type {GridLayout} */
  const result = { groups: new Map(), branches: [], sashes: [] };

  /**
   * @param {LayoutNode} node
   * @param {Rect} rect
   */
  const place = (node, rect) => {
    if (node.type === 'group') {
      result.groups.set(node.id, rect);
      return;
    }

    const horizontal = node.orientation === 'horizontal';
    const limits = node.children.map((child) => measure(child, node.orientation));
    const sizes = fitSizes(node.sizes, limits, horizontal ? rect.width : rect.height);
    /** @type {BranchLayout} */
    const layout = { branch: node, rect, sizes, limits };
    result.branches.push(layout);

    let offset = horizontal ? rect.x : rect.y;
    node.children.forEach((child, index) => {
      if (index > 0) {
        result.sashes.push({
          key: `${node.id}:${node.children[index - 1].id}:${child.id}`,
          layout,
          index: index - 1,
          x: horizontal ? offset : rect.x,
          y: horizontal ? rect.y : offset,
          length: horizontal ? rect.height : rect.width,
        });
      }

      const size = sizes[index];
      place(
        child,
        horizontal
          ? { x: offset, y: rect.y, width: size, height: rect.height }
          : { x: rect.x, y: offset, width: rect.width, height: size },
      );
      offset += size;
    });
  };

  place(root, { x: 0, y: 0, width, height });
  return result;
}
