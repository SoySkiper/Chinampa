import { describe, expect, it } from 'vitest';
import { clamp, fitSizes, fitSizesAround, moveSash, sashRange } from './sizing.js';

/** @typedef {import('./sizing.js').SizeLimits} SizeLimits */

/** @type {SizeLimits} */
const FREE = { min: 0, max: Infinity };

/**
 * @param {number} count
 * @param {Partial<SizeLimits>} [limits]
 * @returns {SizeLimits[]}
 */
const allWith = (count, limits = {}) => Array.from({ length: count }, () => ({ ...FREE, ...limits }));

/** @param {readonly number[]} values */
const sum = (values) => values.reduce((total, value) => total + value, 0);

/**
 * Generador pseudoaleatorio con semilla fija, para que los casos sean siempre los mismos.
 *
 * @param {number} seed
 */
function createRandom(seed) {
  let state = seed;
  /** @param {number} max Entero máximo, incluido. */
  return (max) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return Math.floor((state / 4294967296) * (max + 1));
  };
}

describe('clamp', () => {
  it('acota el valor al intervalo', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('si el mínimo supera al máximo, manda el mínimo', () => {
    expect(clamp(5, 20, 10)).toBe(20);
  });
});

describe('fitSizes', () => {
  it('mantiene las proporciones al crecer y al encoger', () => {
    expect(fitSizes([100, 300], allWith(2), 800)).toEqual([200, 600]);
    expect(fitSizes([200, 600], allWith(2), 400)).toEqual([100, 300]);
  });

  it('reparte a partes iguales si todos los tamaños son 0', () => {
    expect(fitSizes([0, 0, 0], allWith(3), 300)).toEqual([100, 100, 100]);
  });

  it('una vista de tamaño 0 sigue en 0 si su mínimo lo permite', () => {
    expect(fitSizes([0, 100], allWith(2), 200)).toEqual([0, 200]);
    expect(fitSizes([0, 100], [{ min: 50, max: Infinity }, FREE], 200)).toEqual([50, 150]);
  });

  it('respeta los mínimos y reparte el resto entre las demás', () => {
    const limits = [{ min: 80, max: Infinity }, FREE, FREE];

    expect(fitSizes([100, 100, 100], limits, 150)).toEqual([80, 35, 35]);
  });

  it('respeta los máximos y reparte el resto entre las demás', () => {
    const limits = [{ min: 0, max: 120 }, FREE];

    expect(fitSizes([100, 100], limits, 400)).toEqual([120, 280]);
  });

  it('vuelve a repartir cuando fijar una vista hace chocar a otra', () => {
    const limits = [{ min: 0, max: 150 }, { min: 0, max: 210 }, FREE];

    expect(fitSizes([100, 100, 100], limits, 600)).toEqual([150, 210, 240]);
  });

  it('combina mínimos y máximos en el mismo reparto', () => {
    const limits = [{ min: 300, max: Infinity }, { min: 0, max: 50 }, FREE];

    expect(fitSizes([100, 100, 100], limits, 600)).toEqual([300, 50, 250]);
  });

  it('si el total no llega a los mínimos, todas quedan en su mínimo', () => {
    const limits = [
      { min: 80, max: Infinity },
      { min: 60, max: Infinity },
    ];

    expect(fitSizes([100, 100], limits, 100)).toEqual([80, 60]);
  });

  it('si el total supera los máximos, todas quedan en su máximo', () => {
    const limits = [
      { min: 0, max: 120 },
      { min: 0, max: 150 },
    ];

    expect(fitSizes([100, 100], limits, 500)).toEqual([120, 150]);
  });

  it('devuelve enteros que suman exactamente el total', () => {
    expect(fitSizes([100, 100, 100], allWith(3), 1000)).toEqual([333, 334, 333]);
  });

  it('con una lista vacía devuelve una lista vacía', () => {
    expect(fitSizes([], [], 500)).toEqual([]);
  });

  it('no modifica los tamaños de entrada', () => {
    const sizes = [100, 300];

    fitSizes(sizes, allWith(2), 800);

    expect(sizes).toEqual([100, 300]);
  });

  it('en 500 casos pseudoaleatorios respeta límites, enteros y suma', () => {
    const random = createRandom(42);

    for (let run = 0; run < 500; run++) {
      const count = 1 + random(5);
      const limits = Array.from({ length: count }, () => {
        const min = random(200);
        return { min, max: random(3) === 0 ? Infinity : min + random(400) };
      });
      const sizes = Array.from({ length: count }, () => random(600));
      const total = random(2000);

      const result = fitSizes(sizes, limits, total);

      const context = JSON.stringify({ sizes, limits, total, result });
      result.forEach((size, i) => {
        expect(Number.isInteger(size), context).toBe(true);
        expect(size, context).toBeGreaterThanOrEqual(limits[i].min);
        expect(size, context).toBeLessThanOrEqual(limits[i].max);
      });
      const minTotal = sum(limits.map((limit) => limit.min));
      const maxTotal = sum(limits.map((limit) => limit.max));
      if (total >= minTotal && total <= maxTotal) {
        expect(sum(result), context).toBe(total);
      }
    }
  });
});

describe('fitSizesAround', () => {
  it('la vista indicada conserva su tamaño y las demás se reparten el resto', () => {
    expect(fitSizesAround([300, 300, 100], allWith(3), 2, 600)).toEqual([250, 250, 100]);
    expect(fitSizesAround([200, 100, 400], allWith(3), 0, 600)).toEqual([200, 80, 320]);
  });

  it('la vista cede si las demás no pueden encoger lo suficiente', () => {
    const limits = [{ min: 250, max: Infinity }, { min: 250, max: Infinity }, FREE];

    expect(fitSizesAround([300, 300, 200], limits, 2, 600)).toEqual([250, 250, 100]);
  });

  it('la vista respeta sus propios límites', () => {
    const limits = [FREE, { min: 80, max: 120 }];

    expect(fitSizesAround([300, 50], limits, 1, 400)).toEqual([320, 80]);
    expect(fitSizesAround([300, 500], limits, 1, 400)).toEqual([280, 120]);
  });
});

describe('sashRange', () => {
  it('lo limita lo que encoge un lado y lo que crece el otro', () => {
    const limits = allWith(2, { min: 40 });

    expect(sashRange([100, 100], limits, 0)).toEqual({ min: -60, max: 60 });
  });

  it('suma el margen de todas las vistas de cada lado', () => {
    const limits = allWith(3, { min: 40 });

    expect(sashRange([100, 100, 100], limits, 0)).toEqual({ min: -60, max: 120 });
    expect(sashRange([100, 100, 100], limits, 1)).toEqual({ min: -120, max: 60 });
  });

  it('un máximo en el lado que crece también limita', () => {
    const limits = [{ min: 0, max: 130 }, FREE];

    expect(sashRange([100, 100], limits, 0)).toEqual({ min: -100, max: 30 });
  });

  it('es cero si las vistas tienen tamaño fijo', () => {
    const limits = allWith(2, { min: 100, max: 100 });

    expect(sashRange([100, 100], limits, 0)).toEqual({ min: 0, max: 0 });
  });
});

describe('moveSash', () => {
  it('la vista anterior crece y la siguiente encoge', () => {
    expect(moveSash([100, 100, 100], allWith(3), 0, 30)).toEqual([130, 70, 100]);
  });

  it('con un delta negativo ocurre lo contrario', () => {
    expect(moveSash([100, 100, 100], allWith(3), 0, -30)).toEqual([70, 130, 100]);
  });

  it('cuando el vecino llega a su mínimo, encoge el siguiente', () => {
    expect(moveSash([100, 100, 100], allWith(3, { min: 40 }), 0, 90)).toEqual([190, 40, 70]);
  });

  it('se detiene cuando ninguna vista puede encoger más', () => {
    expect(moveSash([100, 100, 100], allWith(3, { min: 40 }), 0, 500)).toEqual([220, 40, 40]);
  });

  it('respeta el máximo de la vista que crece', () => {
    const limits = [{ min: 0, max: 150 }, FREE, FREE];

    expect(moveSash([100, 100, 100], limits, 0, 90)).toEqual([150, 50, 100]);
  });

  it('cuando el vecino llega a su máximo, crece el siguiente', () => {
    const limits = [FREE, { min: 0, max: 120 }, FREE];

    expect(moveSash([100, 100, 100], limits, 1, 50)).toEqual([130, 120, 50]);
  });

  it('redondea los deltas fraccionarios', () => {
    expect(moveSash([100, 100], allWith(2), 0, 10.4)).toEqual([110, 90]);
  });

  it('con delta 0 devuelve una copia sin cambios', () => {
    const sizes = [100, 100];

    const result = moveSash(sizes, allWith(2), 0, 0);

    expect(result).toEqual(sizes);
    expect(result).not.toBe(sizes);
  });

  it('no modifica los tamaños de entrada', () => {
    const sizes = [100, 100, 100];

    moveSash(sizes, allWith(3, { min: 40 }), 0, 90);

    expect(sizes).toEqual([100, 100, 100]);
  });

  it('en 500 casos pseudoaleatorios conserva la suma y respeta los límites', () => {
    const random = createRandom(7);

    for (let run = 0; run < 500; run++) {
      const count = 2 + random(4);
      const limits = Array.from({ length: count }, () => {
        const min = random(100);
        return { min, max: random(2) === 0 ? Infinity : min + 50 + random(300) };
      });
      const sizes = limits.map(({ min, max }) => min + random(max === Infinity ? 400 : max - min));
      const sashIndex = random(count - 2);
      const delta = random(1200) - 600;

      const result = moveSash(sizes, limits, sashIndex, delta);

      const context = JSON.stringify({ sizes, limits, sashIndex, delta, result });
      expect(sum(result), context).toBe(sum(sizes));
      result.forEach((size, i) => {
        expect(size, context).toBeGreaterThanOrEqual(limits[i].min);
        expect(size, context).toBeLessThanOrEqual(limits[i].max);
      });
      // Las vistas del lado opuesto al movimiento nunca se mueven al revés.
      const before = sum(result.slice(0, sashIndex + 1)) - sum(sizes.slice(0, sashIndex + 1));
      expect(Math.abs(before), context).toBeLessThanOrEqual(Math.abs(delta));
      expect(before === 0 || Math.sign(before) === Math.sign(delta), context).toBe(true);
    }
  });
});
