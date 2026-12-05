import { describe, expect, it } from 'vitest';
import { EDGE_FRACTION, edgeAt, slotAt, zoneAt } from './drop-zones.js';

describe('zoneAt', () => {
  const rect = { x: 100, y: 50, width: 400, height: 200 };

  it('el centro del hueco es la zona central', () => {
    expect(zoneAt(rect, 300, 150)).toBe('center');
  });

  it('cada borde tiene su zona', () => {
    expect(zoneAt(rect, 110, 150)).toBe('left');
    expect(zoneAt(rect, 490, 150)).toBe('right');
    expect(zoneAt(rect, 300, 60)).toBe('top');
    expect(zoneAt(rect, 300, 240)).toBe('bottom');
  });

  it('la zona de un borde ocupa una fracción del lado, no unos píxeles fijos', () => {
    const edge = rect.width * EDGE_FRACTION;

    expect(zoneAt(rect, rect.x + edge - 1, 150)).toBe('left');
    expect(zoneAt(rect, rect.x + edge, 150)).toBe('center');
    expect(zoneAt(rect, rect.x + rect.width - edge, 150)).toBe('center');
    expect(zoneAt(rect, rect.x + rect.width - edge + 1, 150)).toBe('right');
  });

  it('en una esquina gana el borde más cercano en proporción', () => {
    // A 40 px del borde izquierdo (10 % del ancho) y a 30 del superior (15 % del alto).
    expect(zoneAt(rect, 140, 80)).toBe('left');
    // A 80 px del izquierdo (20 %) y a 20 del superior (10 %).
    expect(zoneAt(rect, 180, 70)).toBe('top');
  });

  it('en un empate gana el primero: izquierda, derecha, arriba, abajo', () => {
    const square = { x: 0, y: 0, width: 100, height: 100 };

    expect(zoneAt(square, 10, 10)).toBe('left');
    expect(zoneAt(square, 90, 10)).toBe('right');
    expect(zoneAt(square, 90, 90)).toBe('right');
  });

  it('sin zona central, gana siempre el borde más cercano', () => {
    expect(zoneAt(rect, 290, 150, false)).toBe('left');
    expect(zoneAt(rect, 310, 150, false)).toBe('right');
    expect(zoneAt(rect, 300, 140, false)).toBe('top');
    expect(zoneAt(rect, 300, 160, false)).toBe('bottom');
  });

  it('un hueco sin tamaño no rompe el cálculo', () => {
    expect(zoneAt({ x: 0, y: 0, width: 0, height: 0 }, 0, 0)).toBe('center');
    expect(zoneAt({ x: 0, y: 0, width: 0, height: 100 }, 0, 5)).toBe('top');
  });
});

describe('edgeAt', () => {
  it('devuelve el borde del que el punto está a menos de `size` píxeles', () => {
    expect(edgeAt(800, 600, 5, 300, 16)).toBe('left');
    expect(edgeAt(800, 600, 795, 300, 16)).toBe('right');
    expect(edgeAt(800, 600, 400, 5, 16)).toBe('top');
    expect(edgeAt(800, 600, 400, 595, 16)).toBe('bottom');
  });

  it('lejos de todos los bordes no devuelve ninguno', () => {
    expect(edgeAt(800, 600, 400, 300, 16)).toBeUndefined();
    expect(edgeAt(800, 600, 16, 300, 16)).toBeUndefined();
    expect(edgeAt(800, 600, 15, 300, 16)).toBe('left');
  });

  it('en una esquina gana el borde más cercano', () => {
    expect(edgeAt(800, 600, 4, 10, 16)).toBe('left');
    expect(edgeAt(800, 600, 10, 4, 16)).toBe('top');
  });
});

describe('slotAt', () => {
  const tabs = [
    { start: 0, end: 100 },
    { start: 100, end: 160 },
    { start: 160, end: 300 },
  ];

  it('antes de la mitad de la primera pestaña, el hueco es el 0', () => {
    expect(slotAt(tabs, -20)).toBe(0);
    expect(slotAt(tabs, 49)).toBe(0);
  });

  it('el hueco cambia en la mitad de cada pestaña', () => {
    expect(slotAt(tabs, 50)).toBe(1);
    expect(slotAt(tabs, 129)).toBe(1);
    expect(slotAt(tabs, 130)).toBe(2);
    expect(slotAt(tabs, 229)).toBe(2);
    expect(slotAt(tabs, 230)).toBe(3);
  });

  it('más allá de la última pestaña, el hueco es el del final', () => {
    expect(slotAt(tabs, 5000)).toBe(3);
  });

  it('sin pestañas solo hay un hueco', () => {
    expect(slotAt([], 100)).toBe(0);
  });
});
