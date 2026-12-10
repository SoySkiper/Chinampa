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

/**
 * @param {HTMLElement} target
 * @param {string} key
 * @param {KeyboardEventInit} [init] Por ejemplo, un modificador.
 */
function keydown(target, key, init = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('Sash: recorrido', () => {
  it('hasta que se le dice su recorrido no recibe el foco', () => {
    const { sash } = createSash();

    expect(sash.element.hasAttribute('tabindex')).toBe(false);
    expect(sash.element.hasAttribute('aria-valuenow')).toBe(false);
  });

  it('con recorrido es una parada del tabulador y dice dónde está, de 0 a 100', () => {
    const { sash } = createSash();

    sash.setRange({ min: -100, max: 300 });

    expect(sash.element.tabIndex).toBe(0);
    expect(sash.element.getAttribute('aria-valuenow')).toBe('25');
    expect(sash.element.classList.contains('dock-sash-disabled')).toBe(false);
  });

  it.each([
    [0, 200, '0'],
    [-200, 0, '100'],
    [-1, 2, '33'],
    [-250, 250, '50'],
  ])('entre %d y %d, el valor es %s', (min, max, now) => {
    const { sash } = createSash();

    sash.setRange({ min, max });

    expect(sash.element.getAttribute('aria-valuenow')).toBe(now);
  });

  it('sin recorrido no se arrastra ni recibe el foco', () => {
    const { sash } = createSash();
    sash.setRange({ min: -50, max: 50 });

    sash.setRange({ min: 0, max: 0 });

    expect(sash.element.classList.contains('dock-sash-disabled')).toBe(true);
    expect(sash.element.hasAttribute('tabindex')).toBe(false);
    expect(sash.element.hasAttribute('aria-valuenow')).toBe(false);
  });

  it('con `enabled` en false tampoco, aunque tenga recorrido', () => {
    const { sash } = createSash();

    sash.setRange({ min: -50, max: 50 }, false);

    expect(sash.element.classList.contains('dock-sash-disabled')).toBe(true);
    expect(sash.element.hasAttribute('tabindex')).toBe(false);
    expect(sash.element.hasAttribute('aria-valuenow')).toBe(false);
  });

  it('vuelve a recibir el foco cuando recupera su recorrido', () => {
    const { sash } = createSash();
    sash.setRange({ min: -50, max: 50 }, false);

    sash.setRange({ min: -50, max: 50 });

    expect(sash.element.classList.contains('dock-sash-disabled')).toBe(false);
    expect(sash.element.tabIndex).toBe(0);
    expect(sash.element.getAttribute('aria-valuenow')).toBe('50');
  });

  it('lleva el nombre que se le da', () => {
    const { sash } = createSash({ label: 'Cambiar tamaño' });
    const { sash: unnamed } = createSash();

    expect(sash.element.getAttribute('aria-label')).toBe('Cambiar tamaño');
    expect(unnamed.element.hasAttribute('aria-label')).toBe(false);
  });
});

describe('Sash: teclado', () => {
  it.each(
    /** @type {const} */ ([
      ['horizontal', 'ArrowLeft', -16],
      ['horizontal', 'ArrowRight', 16],
      ['vertical', 'ArrowUp', -16],
      ['vertical', 'ArrowDown', 16],
      ['horizontal', 'Home', -Infinity],
      ['horizontal', 'End', Infinity],
      ['vertical', 'Home', -Infinity],
      ['vertical', 'End', Infinity],
    ]),
  )('en un reparto %s, %s es un arrastre entero de %d píxeles', (orientation, pressed, delta) => {
    const { sash, onDragStart, onDrag, onDragEnd } = createSash({ orientation });

    const event = keydown(sash.element, pressed);

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDrag.mock.calls).toEqual([[delta]]);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    // Sin esto, la tecla desplazaría la página.
    expect(event.defaultPrevented).toBe(true);
    expect(sash.dragging).toBe(false);
    expect(sash.element.classList.contains('dock-sash-active')).toBe(false);
  });

  it.each(
    /** @type {const} */ ([
      ['horizontal', 'ArrowUp'],
      ['horizontal', 'ArrowDown'],
      ['vertical', 'ArrowLeft'],
      ['vertical', 'ArrowRight'],
      ['horizontal', 'Enter'],
      ['horizontal', 'Tab'],
    ]),
  )('en un reparto %s, %s no es del sash', (orientation, pressed) => {
    const { sash, onDragStart, onDrag } = createSash({ orientation });

    const event = keydown(sash.element, pressed);

    expect(onDragStart).not.toHaveBeenCalled();
    expect(onDrag).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(['shiftKey', 'ctrlKey', 'altKey', 'metaKey'])('con %s, las teclas no son del sash', (modifier) => {
    const { sash, onDragStart } = createSash();

    for (const pressed of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      expect(keydown(sash.element, pressed, { [modifier]: true }).defaultPrevented).toBe(false);
    }

    expect(onDragStart).not.toHaveBeenCalled();
  });

  it('si onDragStart devuelve false, la tecla no mueve nada', () => {
    const { sash, onDrag, onDragEnd } = createSash({ onDragStart: () => false });

    const event = keydown(sash.element, 'ArrowRight');

    expect(onDrag).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('mientras se arrastra con el puntero, las teclas no cuentan', () => {
    const { sash, onDragStart, onDrag, onDragEnd } = createSash();
    pointer(sash.element, 'pointerdown', { clientX: 100 });

    keydown(sash.element, 'ArrowRight');

    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDrag).not.toHaveBeenCalled();
    expect(onDragEnd).not.toHaveBeenCalled();
    expect(sash.dragging).toBe(true);
  });
});
