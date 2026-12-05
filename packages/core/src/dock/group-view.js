import { safely } from '../lifecycle/safely.js';
import { createTabsHeader } from './tabs-header.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('./dock.js').Dock} Dock */

/**
 * Lo que recibe una cabecera al crearse.
 *
 * @typedef {Object} HeaderContext
 * @property {GroupNode} group Grupo tal como está en ese momento.
 * @property {Dock} dock Para despachar comandos con `dock.model` o hablar
 *   con los paneles por `dock.bus`.
 */

/**
 * Cabecera de un grupo.
 *
 * @typedef {Object} HeaderRenderer
 * @property {HTMLElement} element Ocupa todo el ancho del grupo. Su alto lo
 *   fija el CSS (`--dock-header-height`).
 * @property {(group: GroupNode) => void} [update] Se llama cuando cambian los
 *   paneles del grupo o el que está a la vista.
 * @property {() => void} [dispose] Se llama cuando la cabecera se retira.
 */

/** @typedef {(context: HeaderContext) => HeaderRenderer} HeaderFactory */

/**
 * Distancia, en píxeles, entre cada borde del hueco de un grupo y la zona
 * donde va el contenido de sus paneles.
 *
 * @typedef {Object} Insets
 * @property {number} top
 * @property {number} right
 * @property {number} bottom
 * @property {number} left
 */

/**
 * @typedef {Object} GroupViewOptions
 * @property {Dock} dock
 * @property {string} header Cabecera de los grupos que no piden otra.
 * @property {Readonly<Record<string, HeaderFactory>>} headers Cabeceras
 *   propias, por nombre.
 * @property {(error: unknown) => void} onError Recibe los errores de las
 *   cabeceras propias.
 */

/** @type {Insets} */
const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/**
 * Vista de un grupo dentro de su hueco del grid: la cabecera, si la tiene, y
 * debajo la zona del contenido.
 *
 * Esa zona está vacía: el contenido de los paneles vive en otra capa, que lo
 * coloca justo encima. Así un panel no cambia de padre en el DOM cuando pasa
 * de un grupo a otro.
 */
export class GroupView {
  /**
   * @readonly
   * @type {HTMLElement}
   */
  element;

  /**
   * Zona sobre la que se coloca el contenido del panel a la vista.
   *
   * @readonly
   * @type {HTMLElement}
   */
  body;

  /** @type {GroupViewOptions} */
  #options;
  /** Nombre de la cabecera en uso; `none` si no hay. @type {string | null} */
  #kind = null;
  /** @type {HeaderRenderer | null} */
  #header = null;
  /** @type {HTMLElement | null} */
  #headerSlot = null;
  /** @type {Insets | null} */
  #insets = null;

  /**
   * @param {GroupNode} group
   * @param {GroupViewOptions} options
   */
  constructor(group, options) {
    this.#options = options;
    const { ownerDocument } = options.dock.element;

    this.element = ownerDocument.createElement('div');
    this.element.className = 'dock-group';
    this.body = ownerDocument.createElement('div');
    this.body.className = 'dock-group-body';
    this.element.appendChild(this.body);

    this.update(group);
  }

  /**
   * Márgenes del contenido dentro del hueco del grupo. Se miden en el DOM la
   * primera vez que se piden y después de cada `update` o `invalidateInsets`.
   *
   * @returns {Insets}
   */
  get insets() {
    this.#insets ??= this.#measure();
    return this.#insets;
  }

  /** Hace que los márgenes se vuelvan a medir la próxima vez que se pidan. */
  invalidateInsets() {
    this.#insets = null;
  }

  /**
   * Refleja el grupo. Cambia de cabecera si el grupo pide otra.
   *
   * @param {GroupNode} group
   */
  update(group) {
    const { header, headers, onError } = this.#options;
    const wanted = group.header ?? header;
    // Un nombre desconocido se queda con las pestañas: es mejor que un grupo
    // del que no se puede cerrar ni elegir nada.
    const kind = wanted === 'none' || Object.hasOwn(headers, wanted) ? wanted : 'tabs';

    if (kind === this.#kind) {
      safely(() => this.#header?.update?.(group), onError);
    } else {
      this.#removeHeader();
      this.#kind = kind;
      this.element.dataset.header = kind;
      if (kind !== 'none') this.#addHeader(headers[kind] ?? createTabsHeader, group);
    }
    this.#insets = null;
  }

  /** Retira la cabecera y quita la vista del DOM. */
  dispose() {
    this.#removeHeader();
    this.element.remove();
  }

  /**
   * @param {HeaderFactory} factory
   * @param {GroupNode} group
   */
  #addHeader(factory, group) {
    const { dock, onError } = this.#options;
    const header = safely(() => {
      const created = factory({ group, dock });
      // Mejor avisar aquí que fallar al colocarla, a mitad del pintado.
      if (!created?.element) throw new TypeError('La cabecera no ha devuelto `element`');
      return created;
    }, onError);
    if (!header) return;

    const slot = this.element.ownerDocument.createElement('div');
    slot.className = 'dock-group-header';
    slot.appendChild(header.element);
    this.element.insertBefore(slot, this.body);

    this.#header = header;
    this.#headerSlot = slot;
  }

  #removeHeader() {
    const header = this.#header;
    this.#header = null;
    this.#headerSlot?.remove();
    this.#headerSlot = null;
    if (header) safely(() => header.dispose?.(), this.#options.onError);
  }

  /** @returns {Insets} */
  #measure() {
    const cell = this.element.parentElement;
    if (!cell) return NO_INSETS;

    // Posición de la zona de contenido respecto al hueco. `offsetTop` no se ve
    // afectado por las transformaciones CSS, a diferencia de
    // `getBoundingClientRect`.
    let top = 0;
    let left = 0;
    /** @type {HTMLElement | null} */
    let node = this.body;
    while (node && node !== cell) {
      top += node.offsetTop;
      left += node.offsetLeft;
      node = /** @type {HTMLElement | null} */ (node.offsetParent);
    }

    return {
      top,
      left,
      right: Math.max(0, cell.offsetWidth - left - this.body.offsetWidth),
      bottom: Math.max(0, cell.offsetHeight - top - this.body.offsetHeight),
    };
  }
}
