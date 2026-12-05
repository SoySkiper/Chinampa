/**
 * Zonas en las que se puede soltar lo que se arrastra. Funciones puras, sin
 * DOM: reciben coordenadas y devuelven en qué zona cae el punto.
 */

/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../model/commands.js').LayoutPosition} LayoutPosition */

/** @typedef {'left' | 'right' | 'top' | 'bottom'} Edge */

/**
 * Tramo que ocupa una pestaña a lo largo de su cabecera.
 *
 * @typedef {Object} Span
 * @property {number} start
 * @property {number} end
 */

/** Parte del ancho, o del alto, de un grupo que ocupa cada zona de borde. */
export const EDGE_FRACTION = 0.25;

/**
 * El borde más cercano, dadas las distancias a los cuatro. Si empatan, gana
 * el primero en este orden: izquierda, derecha, arriba, abajo.
 *
 * @param {number} left
 * @param {number} right
 * @param {number} top
 * @param {number} bottom
 * @returns {{ edge: Edge, distance: number }}
 */
function nearest(left, right, top, bottom) {
  /** @type {Edge} */
  let edge = 'left';
  let distance = left;
  if (right < distance) {
    edge = 'right';
    distance = right;
  }
  if (top < distance) {
    edge = 'top';
    distance = top;
  }
  if (bottom < distance) {
    edge = 'bottom';
    distance = bottom;
  }
  return { edge, distance };
}

/**
 * Zona de `rect` en la que cae el punto: uno de sus cuatro bordes o el
 * centro.
 *
 * Las distancias se miden como fracción del lado. Así, en un hueco alargado,
 * las zonas de los bordes cortos no se comen a las de los largos.
 *
 * @param {Rect} rect
 * @param {number} x
 * @param {number} y
 * @param {boolean} [center] Con `false` no hay zona central: gana siempre el
 *   borde más cercano. Por defecto, `true`.
 * @returns {LayoutPosition}
 */
export function zoneAt(rect, x, y, center = true) {
  const fx = rect.width > 0 ? (x - rect.x) / rect.width : 0.5;
  const fy = rect.height > 0 ? (y - rect.y) / rect.height : 0.5;
  const { edge, distance } = nearest(fx, 1 - fx, fy, 1 - fy);
  return center && distance >= EDGE_FRACTION ? 'center' : edge;
}

/**
 * Borde de un hueco de `width` × `height` del que el punto está a menos de
 * `size` píxeles, o `undefined` si no está junto a ninguno.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @returns {Edge | undefined}
 */
export function edgeAt(width, height, x, y, size) {
  const { edge, distance } = nearest(x, width - x, y, height - y);
  return distance < size ? edge : undefined;
}

/**
 * Hueco entre pestañas que le toca a la coordenada `at`: 0 es antes de la
 * primera y `tabs.length`, después de la última. El cambio de un hueco al
 * siguiente está en la mitad de cada pestaña.
 *
 * @param {readonly Span[]} tabs En el orden en que se ven.
 * @param {number} at
 */
export function slotAt(tabs, at) {
  let slot = 0;
  while (slot < tabs.length && at >= (tabs[slot].start + tabs[slot].end) / 2) slot += 1;
  return slot;
}
