/**
 * Cálculo de tamaños del splitview. Funciones puras, sin DOM.
 *
 * Los tamaños son píxeles a lo largo del eje del splitview. Con límites y
 * total enteros, los resultados también son enteros.
 */

/**
 * @typedef {Object} SizeLimits
 * @property {number} min
 * @property {number} max Puede ser `Infinity`.
 */

/**
 * @typedef {Object} SashRange
 * @property {number} min Desplazamiento máximo hacia el inicio (cero o negativo).
 * @property {number} max Desplazamiento máximo hacia el final (cero o positivo).
 */

/**
 * Acota `value` a `[min, max]`. Si `min > max`, manda `min`.
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

/**
 * Redondea cada tamaño a un entero sin alterar la suma: redondea las
 * fronteras acumuladas en lugar de cada tamaño por separado.
 *
 * @param {readonly number[]} sizes
 * @returns {number[]}
 */
function roundKeepingSum(sizes) {
  let exact = 0;
  let rounded = 0;
  return sizes.map((size) => {
    exact += size;
    const boundary = Math.round(exact);
    const result = boundary - rounded;
    rounded = boundary;
    return result;
  });
}

/**
 * Reparte `total` entre las vistas manteniendo sus proporciones actuales y
 * respetando los límites de cada una.
 *
 * - Si todos los tamaños actuales son 0, reparte a partes iguales.
 * - Si `total` no llega a la suma de mínimos, todas quedan en su mínimo.
 * - Si `total` supera la suma de máximos, todas quedan en su máximo.
 *
 * @param {readonly number[]} sizes Tamaños actuales; actúan como pesos.
 * @param {readonly SizeLimits[]} limits
 * @param {number} total
 * @returns {number[]}
 */
export function fitSizes(sizes, limits, total) {
  const count = sizes.length;
  /** @type {number[]} */
  const result = new Array(count).fill(0);
  /** @type {boolean[]} */
  const fixed = new Array(count).fill(false);
  let remaining = total;
  let free = count;

  // Igual que el reparto de flexbox: se calcula el tamaño ideal de cada vista
  // libre, las que chocan con un límite se fijan en él y lo que queda se
  // vuelve a repartir entre las demás.
  while (free > 0) {
    let weightSum = 0;
    for (let i = 0; i < count; i++) {
      if (!fixed[i]) weightSum += sizes[i];
    }

    /** @type {number[]} */
    const ideal = new Array(count).fill(0);
    /** @type {number[]} */
    const bounded = new Array(count).fill(0);
    let excess = 0;
    for (let i = 0; i < count; i++) {
      if (fixed[i]) continue;
      ideal[i] = weightSum > 0 ? (remaining * sizes[i]) / weightSum : remaining / free;
      bounded[i] = clamp(ideal[i], limits[i].min, limits[i].max);
      excess += bounded[i] - ideal[i];
    }

    // Si los mínimos piden más de lo que los máximos devuelven, se fijan
    // primero los mínimos, y viceversa. Si cuadra, se fijan todas.
    for (let i = 0; i < count; i++) {
      if (fixed[i]) continue;
      const hitsLimit = excess > 0 ? bounded[i] > ideal[i] : excess < 0 ? bounded[i] < ideal[i] : true;
      if (!hitsLimit) continue;
      result[i] = bounded[i];
      fixed[i] = true;
      remaining -= bounded[i];
      free--;
    }
  }

  return roundKeepingSum(result);
}

/**
 * Como `fitSizes`, pero la vista `index` conserva su tamaño y son las demás
 * las que se reparten el resto. Sirve para insertar una vista con un tamaño
 * concreto. La vista solo cede si las demás no pueden encoger lo suficiente.
 *
 * @param {readonly number[]} sizes
 * @param {readonly SizeLimits[]} limits
 * @param {number} index
 * @param {number} total
 * @returns {number[]}
 */
export function fitSizesAround(sizes, limits, index, total) {
  let othersMin = 0;
  for (let i = 0; i < sizes.length; i++) {
    if (i !== index) othersMin += limits[i].min;
  }

  const { min, max } = limits[index];
  const own = clamp(Math.round(sizes[index]), min, Math.max(min, Math.min(max, total - othersMin)));

  const result = fitSizes(
    sizes.filter((_, i) => i !== index),
    limits.filter((_, i) => i !== index),
    total - own,
  );
  result.splice(index, 0, own);
  return result;
}

/**
 * Cuánto se puede desplazar el sash `sashIndex`, que separa la vista
 * `sashIndex` de la siguiente.
 *
 * @param {readonly number[]} sizes
 * @param {readonly SizeLimits[]} limits
 * @param {number} sashIndex
 * @returns {SashRange}
 */
export function sashRange(sizes, limits, sashIndex) {
  let growBefore = 0;
  let shrinkBefore = 0;
  let growAfter = 0;
  let shrinkAfter = 0;

  for (let i = 0; i < sizes.length; i++) {
    const grow = Math.max(0, limits[i].max - sizes[i]);
    const shrink = Math.max(0, sizes[i] - limits[i].min);
    if (i <= sashIndex) {
      growBefore += grow;
      shrinkBefore += shrink;
    } else {
      growAfter += grow;
      shrinkAfter += shrink;
    }
  }

  return {
    min: 0 - Math.min(shrinkBefore, growAfter),
    max: Math.min(growBefore, shrinkAfter),
  };
}

/**
 * Reparte `amount` (positivo crece, negativo encoge) entre las vistas,
 * empezando por `start` y alejándose del sash en la dirección `step`.
 *
 * @param {number[]} sizes Se modifica.
 * @param {readonly SizeLimits[]} limits
 * @param {number} start
 * @param {1 | -1} step
 * @param {number} amount
 */
function spread(sizes, limits, start, step, amount) {
  let pending = amount;
  for (let i = start; i >= 0 && i < sizes.length && pending !== 0; i += step) {
    const next = clamp(sizes[i] + pending, limits[i].min, limits[i].max);
    pending -= next - sizes[i];
    sizes[i] = next;
  }
}

/**
 * Desplaza el sash `sashIndex` en `delta` píxeles (positivo hacia el final).
 *
 * El vecino inmediato de cada lado absorbe el cambio; cuando llega a su
 * límite, lo sigue absorbiendo el siguiente. El desplazamiento se recorta a
 * lo que los límites permiten, así que la suma de tamaños no cambia.
 *
 * Durante un arrastre, `sizes` debe ser siempre el estado inicial del
 * arrastre y `delta` el desplazamiento total: así volver al punto de partida
 * restaura los tamaños exactos.
 *
 * @param {readonly number[]} sizes
 * @param {readonly SizeLimits[]} limits
 * @param {number} sashIndex
 * @param {number} delta
 * @returns {number[]} Copia con los tamaños nuevos.
 */
export function moveSash(sizes, limits, sashIndex, delta) {
  const range = sashRange(sizes, limits, sashIndex);
  const applied = clamp(Math.round(delta), range.min, range.max);

  const result = [...sizes];
  if (applied !== 0) {
    spread(result, limits, sashIndex, -1, applied);
    spread(result, limits, sashIndex + 1, 1, -applied);
  }
  return result;
}
