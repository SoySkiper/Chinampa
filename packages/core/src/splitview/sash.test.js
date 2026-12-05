import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Sash } from './sash.js';

/** @typedef {import('./sash.js').SashOptions} SashOptions */

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.mocked(HTMLElement.prototype.hasPointerCapture).mockReturnValue(false);
});

/** @param {Partial<SashOptions>} [options] */
function createSash(options = {}) {
  const handlers = { onDragStart: vi.fn(() => true), onDrag: vi.fn(), onDragEnd: vi.fn() };
  const sash = new Sash(document, { orientation: 'horizontal', ...handlers, ...options });
  document.body.appendChild(sash.element);
  return { sash, ...handlers };
}

/**
 * @param {HTMLElement} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  const event = new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('Sash', () => {
  it('crea un separador con la clase de su orientación', () => {
    const { sash } = createSash();

    expect(sash.element.className).toBe('dock-sash dock-sash-horizontal');
    expect(sash.element.getAttribute('role')).toBe('separator');
    expect(sash.element.getAttribute('aria-orientation')).toBe('vertical');
  });

  it('el de un reparto vertical es una línea horizontal', () => {
    const { sash } = createSash({ orientation: 'vertical' });

    expect(sash.element.className).toBe('dock-sash dock-sash-vertical');
    expect(sash.element.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('crea el elemento en el documento que recibe', () => {
    const other = document.implementation.createHTMLDocument('popout');

    const sash = new Sash(other, { orientation: 'horizontal', onDragStart: () => true, onDrag: () => {} });

    expect(sash.element.ownerDocument).toBe(other);
  });

  it('al pulsar empieza el arrastre, captura el puntero y evita la selección de texto', () => {
    const { sash, onDragStart } = createSash();

    const event = pointer(sash.element, 'pointerdown', { clientX: 100 });

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(sash.dragging).toBe(true);
    expect(sash.element.classList.contains('dock-sash-active')).toBe(true);
    expect(sash.element.setPointerCapture).toHaveBeenCalledWith(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('avisa del desplazamiento total desde el inicio, en el eje X si es horizontal', () => {
    const { sash, onDrag } = createSash();

    pointer(sash.element, 'pointerdown', { clientX: 100, clientY: 50 });
    pointer(sash.element, 'pointermove', { clientX: 130, clientY: 90 });
    pointer(sash.element, 'pointermove', { clientX: 80, clientY: 10 });

    expect(onDrag.mock.calls).toEqual([[30], [-20]]);
  });

  it('en el eje Y si es vertical', () => {
    const { sash, onDrag } = createSash({ orientation: 'vertical' });

    pointer(sash.element, 'pointerdown', { clientX: 100, clientY: 50 });
    pointer(sash.element, 'pointermove', { clientX: 130, clientY: 90 });

    expect(onDrag.mock.calls).toEqual([[40]]);
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('%s termina el arrastre', (type) => {
    const { sash, onDrag, onDragEnd } = createSash();
    pointer(sash.element, 'pointerdown', { clientX: 100 });

    pointer(sash.element, type, { clientX: 120 });
    pointer(sash.element, 'pointermove', { clientX: 150 });

    expect(sash.dragging).toBe(false);
    expect(sash.element.classList.contains('dock-sash-active')).toBe(false);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(onDrag).not.toHaveBeenCalled();
  });

  it('si onDragStart devuelve false, no empieza ningún arrastre', () => {
    const { sash, onDrag } = createSash({ onDragStart: () => false });

    const event = pointer(sash.element, 'pointerdown', { clientX: 100 });
    pointer(sash.element, 'pointermove', { clientX: 150 });

    expect(sash.dragging).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(onDrag).not.toHaveBeenCalled();
  });

  it('solo responde al botón principal', () => {
    const { sash, onDragStart } = createSash();

    pointer(sash.element, 'pointerdown', { button: 2 });

    expect(onDragStart).not.toHaveBeenCalled();
    expect(sash.dragging).toBe(false);
  });

  it('ignora a otros punteros mientras dura el arrastre', () => {
    const { sash, onDragStart, onDrag } = createSash();
    pointer(sash.element, 'pointerdown', { clientX: 100 });

    pointer(sash.element, 'pointerdown', { pointerId: 2, clientX: 300 });
    pointer(sash.element, 'pointermove', { pointerId: 2, clientX: 400 });
    pointer(sash.element, 'pointerup', { pointerId: 2 });

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDrag).not.toHaveBeenCalled();
    expect(sash.dragging).toBe(true);
  });

  it('cancel termina el arrastre y suelta el puntero', () => {
    const { sash, onDragEnd } = createSash();
    pointer(sash.element, 'pointerdown', { clientX: 100 });
    vi.mocked(sash.element.hasPointerCapture).mockReturnValue(true);

    sash.cancel();
    sash.cancel();

    expect(sash.dragging).toBe(false);
    expect(sash.element.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('cancel sin arrastre en curso no hace nada', () => {
    const { sash, onDragEnd } = createSash();

    sash.cancel();

    expect(onDragEnd).not.toHaveBeenCalled();
  });

  it('dispose cancela el arrastre y quita el elemento', () => {
    const { sash, onDragEnd } = createSash();
    pointer(sash.element, 'pointerdown', { clientX: 100 });

    sash.dispose();

    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(sash.element.isConnected).toBe(false);
  });
});
