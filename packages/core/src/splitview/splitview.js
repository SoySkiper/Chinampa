import { Emitter } from '../lifecycle/emitter.js';
import { Sash } from './sash.js';
import { clamp, fitSizes, fitSizesAround, moveSash, sashRange } from './sizing.js';

/** @typedef {import('./sizing.js').SizeLimits} SizeLimits */

/**
 * - `horizontal`: las vistas van una al lado de otra.
 * - `vertical`: las vistas van apiladas.
 *
 * @typedef {'horizontal' | 'vertical'} Orientation
 */

/**
 * Lo que el splitview necesita de cada vista.
 *
 * `minimumSize` y `maximumSize` se leen en cada cálculo, así que pueden ser
 * getters cuyo valor cambie con el tiempo.
 *
 * @typedef {Object} SplitviewView
 * @property {HTMLElement} element Ocupa todo el hueco de la vista.
 * @property {number} [minimumSize] Tamaño mínimo en el eje del splitview, en
 *   píxeles enteros. Por defecto, 0.
 * @property {number} [maximumSize] Tamaño máximo. Por defecto, `Infinity`.
 * @property {(size: number, orthogonalSize: number) => void} [layout] Se llama
 *   cuando cambia el tamaño de la vista en cualquiera de los dos ejes.
 */

/**
 * @typedef {Object} SplitviewOptions
 * @property {Orientation} [orientation] Por defecto, `horizontal`.
 * @property {boolean} [locked] Si es `true`, los sashes no se pueden arrastrar.
 * @property {string} [sashLabel] Nombre de los sashes para un lector de
 *   pantalla.
 */

/**
 * @typedef {Object} AddViewOptions
 * @property {number} [size] Tamaño de la vista nueva. Sin él, recibe una
 *   parte igual a la media de las demás.
 * @property {number} [index] Posición. Por defecto, al final.
 */

/**
 * @typedef {Object} PaneItem
 * @property {SplitviewView} view
 * @property {HTMLElement} pane Envoltorio que posiciona el elemento de la vista.
 * @property {number} size
 * @property {number} laidOutSize Último tamaño comunicado a `view.layout`.
 * @property {number} laidOutOrthogonalSize
 */

/**
 * @typedef {Object} SashDrag
 * @property {Sash} sash
 * @property {number} sashIndex
 * @property {number[]} sizes Tamaños al empezar.
 */

/**
 * Reparte un contenedor entre varias vistas a lo largo de un eje, con un sash
 * arrastrable entre cada par.
 *
 * Los tamaños que se dan antes del primer `layout` actúan como proporciones.
 */
export class Splitview {
  /**
   * Elemento raíz, hijo del contenedor recibido.
   *
   * @readonly
   * @type {HTMLElement}
   */
  element;

  /** @type {Orientation} */
  #orientation;
  /** @type {string | undefined} */
  #sashLabel;
  #locked = false;
  /** @type {PaneItem[]} */
  #items = [];
  /** El sash `i` separa la vista `i` de la `i + 1`. @type {Sash[]} */
  #sashes = [];
  #size = 0;
  #orthogonalSize = 0;
  #laidOut = false;
  /** @type {SashDrag | null} */
  #drag = null;
  /** @type {Emitter<void>} */
  #onDidUserResize = new Emitter();

  /** Se emite cuando el usuario cambia los tamaños arrastrando un sash. */
  onDidUserResize = this.#onDidUserResize.on;

  /**
   * @param {HTMLElement} container
   * @param {SplitviewOptions} [options]
   */
  constructor(container, options = {}) {
    this.#orientation = options.orientation ?? 'horizontal';
    this.#sashLabel = options.sashLabel;

    this.element = container.ownerDocument.createElement('div');
    this.element.className = `dock-splitview dock-splitview-${this.#orientation}`;
    container.appendChild(this.element);

    this.locked = options.locked ?? false;
  }

  get orientation() {
    return this.#orientation;
  }

  /** Número de vistas. */
  get length() {
    return this.#items.length;
  }

  get locked() {
    return this.#locked;
  }

  /** Bloquea o desbloquea el arrastre de todos los sashes. */
  set locked(value) {
    this.#locked = value;
    this.element.classList.toggle('dock-splitview-locked', value);
    this.#endDrag();
    this.#render();
  }

  /**
   * Añade una vista. Las demás se reparten el espacio que queda, manteniendo
   * sus proporciones.
   *
   * @param {SplitviewView} view
   * @param {AddViewOptions} [options]
   */
  addView(view, options = {}) {
    const index = clamp(options.index ?? this.#items.length, 0, this.#items.length);

    const pane = this.element.ownerDocument.createElement('div');
    pane.className = 'dock-pane';
    pane.appendChild(view.element);
    // El orden en el DOM no importa: las vistas se posicionan en absoluto. Así
    // reordenar nunca mueve nodos, que recargaría los iframes que contengan.
    this.element.appendChild(pane);

    const size = options.size ?? this.#averageSize();
    this.#items.splice(index, 0, { view, pane, size, laidOutSize: -1, laidOutOrthogonalSize: -1 });
    this.#endDrag();
    this.#syncSashes();

    if (this.#laidOut) {
      const sizes = this.getSizes();
      const limits = this.#limits();
      this.#setSizes(
        options.size === undefined
          ? fitSizes(sizes, limits, this.#size)
          : fitSizesAround(sizes, limits, index, this.#size),
      );
    }
  }

  /**
   * Quita una vista y reparte su espacio entre las demás. No la destruye: se
   * devuelve para que quien llama decida qué hacer con ella.
   *
   * @param {number} index
   * @returns {SplitviewView}
   */
  removeView(index) {
    this.#assertIndex(index);
    const [item] = this.#items.splice(index, 1);
    item.view.element.remove();
    item.pane.remove();
    this.#endDrag();
    this.#syncSashes();

    if (this.#laidOut) {
      this.#setSizes(fitSizes(this.getSizes(), this.#limits(), this.#size));
    }
    return item.view;
  }

  /**
   * Cambia una vista de posición. Los tamaños de las vistas no cambian.
   *
   * @param {number} from
   * @param {number} to
   */
  moveView(from, to) {
    this.#assertIndex(from);
    this.#assertIndex(to);
    const [item] = this.#items.splice(from, 1);
    this.#items.splice(to, 0, item);
    this.#endDrag();
    this.#render();
  }

  /**
   * Da a una vista el tamaño pedido, dentro de lo que permiten los límites.
   * La diferencia la absorben las vistas siguientes (o las anteriores, si es
   * la última), como si se arrastrara su sash.
   *
   * @param {number} index
   * @param {number} size
   */
  resizeView(index, size) {
    this.#assertIndex(index);
    if (!this.#laidOut) {
      this.#items[index].size = size;
      return;
    }
    if (this.#items.length < 2) return;

    const sizes = this.getSizes();
    const delta = size - sizes[index];
    const isLast = index === this.#items.length - 1;
    this.#setSizes(
      isLast
        ? moveSash(sizes, this.#limits(), index - 1, -delta)
        : moveSash(sizes, this.#limits(), index, delta),
    );
  }

  /** Tamaños actuales de las vistas, en orden. */
  getSizes() {
    return this.#items.map((item) => item.size);
  }

  /**
   * Ajusta el splitview a su contenedor. Hay que llamarlo cuando el contenedor
   * cambia de tamaño; las vistas mantienen sus proporciones.
   *
   * @param {number} size Tamaño en el eje del splitview: ancho si es
   *   horizontal, alto si es vertical.
   * @param {number} orthogonalSize Tamaño en el otro eje.
   */
  layout(size, orthogonalSize) {
    this.#size = size;
    this.#orthogonalSize = orthogonalSize;
    this.#laidOut = true;
    this.#setSizes(fitSizes(this.getSizes(), this.#limits(), size));
  }

  /** Quita el splitview del DOM. No destruye las vistas. */
  dispose() {
    this.#endDrag();
    this.#onDidUserResize.dispose();
    this.element.remove();
  }

  /** @param {number} index */
  #assertIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#items.length) {
      throw new RangeError(`No hay ninguna vista en el índice ${index}`);
    }
  }

  /** @returns {SizeLimits[]} */
  #limits() {
    return this.#items.map(({ view }) => ({
      min: view.minimumSize ?? 0,
      max: view.maximumSize ?? Infinity,
    }));
  }

  /** Tamaño por defecto de una vista nueva: la media de las que ya hay. */
  #averageSize() {
    if (this.#items.length === 0) return this.#laidOut ? this.#size : 1;
    return this.getSizes().reduce((total, size) => total + size, 0) / this.#items.length;
  }

  /** @param {readonly number[]} sizes */
  #setSizes(sizes) {
    this.#items.forEach((item, index) => {
      item.size = sizes[index];
    });
    this.#render();
  }

  /** Crea o retira sashes hasta tener uno entre cada par de vistas. */
  #syncSashes() {
    const needed = Math.max(0, this.#items.length - 1);

    while (this.#sashes.length < needed) {
      /** @type {Sash} */
      const sash = new Sash(this.element.ownerDocument, {
        orientation: this.#orientation,
        label: this.#sashLabel,
        onDragStart: () => this.#startDrag(sash),
        onDrag: (delta) => this.#dragTo(delta),
        onDragEnd: () => {
          this.#drag = null;
        },
      });
      this.element.appendChild(sash.element);
      this.#sashes.push(sash);
    }

    while (this.#sashes.length > needed) {
      this.#sashes.pop()?.dispose();
    }
  }

  /** Lleva los tamaños al DOM y avisa a las vistas cuyo tamaño ha cambiado. */
  #render() {
    if (!this.#laidOut) return;

    const horizontal = this.#orientation === 'horizontal';
    const sizes = this.getSizes();
    const limits = this.#limits();
    let offset = 0;

    this.#items.forEach((item, index) => {
      const { style } = item.pane;
      if (horizontal) {
        style.left = `${offset}px`;
        style.width = `${item.size}px`;
      } else {
        style.top = `${offset}px`;
        style.height = `${item.size}px`;
      }
      offset += item.size;

      const sash = this.#sashes.at(index);
      if (sash && index < this.#items.length - 1) {
        if (horizontal) {
          sash.element.style.left = `${offset}px`;
        } else {
          sash.element.style.top = `${offset}px`;
        }
        sash.setRange(sashRange(sizes, limits, index), !this.#locked);
      }

      if (item.laidOutSize !== item.size || item.laidOutOrthogonalSize !== this.#orthogonalSize) {
        item.laidOutSize = item.size;
        item.laidOutOrthogonalSize = this.#orthogonalSize;
        item.view.layout?.(item.size, this.#orthogonalSize);
      }
    });
  }

  /**
   * @param {Sash} sash
   * @returns {boolean} `false` si el arrastre no puede empezar.
   */
  #startDrag(sash) {
    if (this.#drag || this.#locked) return false;

    const sashIndex = this.#sashes.indexOf(sash);
    if (sashIndex === -1) return false;

    this.#drag = { sash, sashIndex, sizes: this.getSizes() };
    return true;
  }

  /** @param {number} delta Desplazamiento total desde el inicio del arrastre. */
  #dragTo(delta) {
    const drag = this.#drag;
    if (!drag) return;

    const sizes = moveSash(drag.sizes, this.#limits(), drag.sashIndex, delta);
    if (sizes.every((size, index) => size === this.#items[index].size)) return;

    this.#setSizes(sizes);
    this.#onDidUserResize.emit();
  }

  /** Termina el arrastre en curso, si lo hay. */
  #endDrag() {
    this.#drag?.sash.cancel();
  }
}
