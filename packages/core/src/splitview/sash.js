/** @typedef {import('./sizing.js').SashRange} SashRange */
/** @typedef {import('./splitview.js').Orientation} Orientation */

/**
 * @typedef {Object} SashOptions
 * @property {Orientation} orientation Orientación del reparto al que
 *   pertenece: `horizontal` si separa dos vistas puestas una al lado de otra,
 *   y entonces el sash se arrastra en el eje X.
 * @property {string} [label] Nombre del sash para un lector de pantalla.
 * @property {() => boolean} onDragStart Se llama al pulsar sobre el sash, y
 *   antes de cada paso que da con el teclado. Si devuelve `false`, no empieza
 *   ningún arrastre.
 * @property {(delta: number) => void} onDrag Recibe el desplazamiento total
 *   desde que empezó el arrastre, en píxeles. Con las teclas Inicio y Fin es
 *   infinito: hasta donde llegue.
 * @property {() => void} [onDragEnd] Se llama cuando el arrastre termina,
 *   también si se cancela.
 * @property {(step: 1 | -1) => void} [onStep] Se llama con AvPág (`1`) y con
 *   RePág (`-1`): es con lo que quien tiene varios sashes pasa el foco de
 *   uno a otro. Sin ella, esas teclas no son suyas.
 */

/** Píxeles que mueve el sash cada pulsación de una flecha. */
const KEY_STEP = 16;

/**
 * Zona de agarre entre dos vistas: un elemento que se arrastra con el
 * puntero. No sabe nada de tamaños: avisa de cuánto se ha movido y quien lo
 * usa decide qué hacer.
 *
 * También se maneja con el teclado, como un separador de ventanas de
 * WAI-ARIA: con el foco en él, las flechas de su eje lo mueven un paso, e
 * Inicio y Fin lo llevan a cada extremo de su recorrido. Cada paso es un
 * arrastre entero: empieza, se mueve y termina.
 *
 * Con `tabStop` en `false` sigue admitiendo el foco, pero el tabulador no para
 * en él: así varios sashes pueden ser una sola parada.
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
  /** Valor de `aria-valuenow`; `null` mientras no se puede mover. @type {string | null} */
  #now = null;
  #tabStop = true;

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
    if (options.label) element.setAttribute('aria-label', options.label);
    element.addEventListener('keydown', this.#onKeyDown);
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

  /** `true` si se puede mover: tiene recorrido y no está bloqueado. */
  get usable() {
    return this.#now !== null;
  }

  get tabStop() {
    return this.#tabStop;
  }

  /** Con `false`, el tabulador no para en él aunque se pueda mover. */
  set tabStop(value) {
    this.#tabStop = value;
    if (this.usable) this.element.tabIndex = value ? 0 : -1;
  }

  /**
   * Refleja el recorrido del sash: cuánto puede moverse hacia cada lado desde
   * donde está. Mientras no tenga recorrido, o con `enabled` en `false`, ni
   * se arrastra ni recibe el foco: lleva la clase `dock-sash-disabled`.
   *
   * Hasta la primera llamada, el sash no recibe el foco.
   *
   * @param {SashRange} range
   * @param {boolean} [enabled]
   */
  setRange({ min, max }, enabled = true) {
    const usable = enabled && max > min;
    this.element.classList.toggle('dock-sash-disabled', !usable);

    // Lo que anuncia un lector de pantalla: dónde está dentro de su
    // recorrido, de 0 a 100.
    const now = usable ? String(Math.round((-min / (max - min)) * 100)) : null;
    if (now === this.#now) return;
    this.#now = now;

    if (now === null) {
      this.element.removeAttribute('tabindex');
      this.element.removeAttribute('aria-valuenow');
    } else {
      this.element.tabIndex = this.#tabStop ? 0 : -1;
      this.element.setAttribute('aria-valuenow', now);
    }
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

  /** @param {KeyboardEvent} event */
  #onKeyDown = (event) => {
    // Sin modificadores: las combinaciones no son suyas.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const horizontal = this.#options.orientation === 'horizontal';
    const { key } = event;
    const { onStep } = this.#options;
    if (onStep && (key === 'PageDown' || key === 'PageUp')) {
      // Sin esto, la tecla desplazaría la página.
      event.preventDefault();
      onStep(key === 'PageDown' ? 1 : -1);
      return;
    }

    /** @type {number | undefined} */
    let delta;
    if (key === (horizontal ? 'ArrowLeft' : 'ArrowUp')) delta = -KEY_STEP;
    else if (key === (horizontal ? 'ArrowRight' : 'ArrowDown')) delta = KEY_STEP;
    else if (key === 'Home') delta = -Infinity;
    else if (key === 'End') delta = Infinity;
    if (delta === undefined || this.#drag || !this.#options.onDragStart()) return;

    // Sin esto, la tecla desplazaría la página.
    event.preventDefault();
    this.#options.onDrag(delta);
    this.#options.onDragEnd?.();
  };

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
