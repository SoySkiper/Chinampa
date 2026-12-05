/** @typedef {import('./splitview.js').Orientation} Orientation */

/**
 * @typedef {Object} SashOptions
 * @property {Orientation} orientation Orientación del reparto al que
 *   pertenece: `horizontal` si separa dos vistas puestas una al lado de otra,
 *   y entonces el sash se arrastra en el eje X.
 * @property {() => boolean} onDragStart Se llama al pulsar sobre el sash. Si
 *   devuelve `false`, no empieza ningún arrastre.
 * @property {(delta: number) => void} onDrag Recibe el desplazamiento total
 *   del puntero desde que empezó el arrastre, en píxeles.
 * @property {() => void} [onDragEnd] Se llama cuando el arrastre termina,
 *   también si se cancela.
 */

/**
 * Zona de agarre entre dos vistas: un elemento que se arrastra con el
 * puntero. No sabe nada de tamaños: avisa de cuánto se ha movido y quien lo
 * usa decide qué hacer.
 */
export class Sash {
  /**
   * @readonly
   * @type {HTMLElement}
   */
  element;

  /** @type {SashOptions} */
  #options;
  /** @type {{ pointerId: number, origin: number } | null} */
  #drag = null;

  /**
   * @param {Document} ownerDocument Documento en el que se crea el elemento.
   * @param {SashOptions} options
   */
  constructor(ownerDocument, options) {
    this.#options = options;

    const element = ownerDocument.createElement('div');
    element.className = `dock-sash dock-sash-${options.orientation}`;
    element.setAttribute('role', 'separator');
    // La orientación de un separador es la de su línea, perpendicular al reparto.
    element.setAttribute('aria-orientation', options.orientation === 'horizontal' ? 'vertical' : 'horizontal');
    element.addEventListener('pointerdown', this.#onPointerDown);
    element.addEventListener('pointermove', this.#onPointerMove);
    element.addEventListener('pointerup', this.#onPointerEnd);
    element.addEventListener('pointercancel', this.#onPointerEnd);
    element.addEventListener('lostpointercapture', this.#onPointerEnd);
    this.element = element;
  }

  /** `true` mientras se está arrastrando. */
  get dragging() {
    return this.#drag !== null;
  }

  /** Termina el arrastre en curso, si lo hay. */
  cancel() {
    const drag = this.#drag;
    if (!drag) return;

    this.#drag = null;
    this.element.classList.remove('dock-sash-active');
    if (this.element.hasPointerCapture(drag.pointerId)) {
      this.element.releasePointerCapture(drag.pointerId);
    }
    this.#options.onDragEnd?.();
  }

  /** Cancela el arrastre en curso y quita el elemento del DOM. */
  dispose() {
    this.cancel();
    this.element.remove();
  }

  /** @param {PointerEvent} event */
  #position(event) {
    return this.#options.orientation === 'horizontal' ? event.clientX : event.clientY;
  }

  /** @param {PointerEvent} event */
  #onPointerDown = (event) => {
    if (this.#drag || event.button !== 0 || !this.#options.onDragStart()) return;

    // Evita que el arrastre seleccione texto.
    event.preventDefault();
    // Con el puntero capturado, el sash sigue recibiendo los eventos aunque el
    // cursor pase por encima de un iframe o salga de la ventana.
    this.element.setPointerCapture(event.pointerId);
    this.element.classList.add('dock-sash-active');
    this.#drag = { pointerId: event.pointerId, origin: this.#position(event) };
  };

  /** @param {PointerEvent} event */
  #onPointerMove = (event) => {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    this.#options.onDrag(this.#position(event) - drag.origin);
  };

  /** @param {PointerEvent} event */
  #onPointerEnd = (event) => {
    if (this.#drag && event.pointerId === this.#drag.pointerId) this.cancel();
  };
}
