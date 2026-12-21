import { safely } from '../lifecycle/safely.js';
import { createTabsHeader } from './tabs-header.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('./dock.js').Dock} Dock */

/**
 * Lo que recibe una cabecera al crearse.
 *
 * @typedef {Object} HeaderContext
 * @property {GroupNode} group Grupo tal como está en ese momento.
 * @property {Dock} dock Para cambiar el layout con sus métodos o hablar con
 *   los paneles por `dock.bus`.
 * @property {HTMLElement} actions Zona de acciones de la cabecera, a
 *   continuación de `element`: la misma que reciben los plugins con
 *   `decorateHeaders`. La cabecera puede poner ahí sus propios botones.
 */

/**
 * Cabecera de un grupo, tal como la ve quien le añade acciones.
 *
 * @typedef {Object} GroupHeader
 * @property {string} groupId Grupo al que pertenece. No cambia mientras la
 *   cabecera exista.
 * @property {HTMLElement} actions Zona de acciones, al final de la cabecera:
 *   es donde van los botones. Lo que queda libre en ella arrastra el grupo.
 */

/**
 * Añade algo a la cabecera de cada grupo, como un botón. Se llama una vez por
 * cabecera; lo que devuelve se libera cuando la cabecera se retira.
 *
 * @typedef {(header: GroupHeader) => import('../lifecycle/disposable.js').Disposable | void} HeaderDecorator
 */

/**
 * Cabecera de un grupo.
 *
 * @typedef {Object} HeaderRenderer
 * @property {HTMLElement} element Ocupa todo el ancho del grupo. Su alto lo
 *   fija el CSS (`--dock-header-height`). Arrastrarlo mueve el grupo, salvo
 *   que se pulse en un botón, un enlace o un campo. Sus elementos con
 *   `data-panel-id` son las pestañas: arrastrar uno mueve ese panel, y lo que
 *   se suelta sobre la cabecera cae entre ellos. Para que la cabecera no
 *   arrastre, basta con `preventDefault()` en su `pointerdown`.
 * @property {boolean} [swap] Con `true`, el grupo intercambia en lugar de
 *   apilar, igual que uno sin cabecera: lo que se suelta en su centro o
 *   sobre esta cabecera cambia de sitio con lo que el grupo tiene. Es lo
 *   que conviene a una cabecera que no deja elegir entre varios paneles,
 *   como la barra de título de una cámara.
 * @property {(group: GroupNode) => void} [update] Se llama cuando cambian los
 *   paneles del grupo o el que está a la vista.
 * @property {() => void} [resize] Se llama cuando el grupo cambia de tamaño,
 *   donde hay `ResizeObserver`.
 * @property {() => void} [dispose] Se llama cuando la cabecera se retira.
 */

/** @typedef {(context: HeaderContext) => HeaderRenderer} HeaderFactory */

/**
 * Lo que el dock busca por nombre, como los componentes de los paneles: un
 * objeto con una propiedad por nombre o una función que lo resuelve cada vez
 * que hace falta, y que puede devolver otra cosa más adelante. La función es
 * lo que usa un adaptador de framework cuyos nombres cambian después de
 * crear el dock.
 *
 * @template T
 * @typedef {Readonly<Record<string, T>> | ((name: string) => T | undefined)} Registry
 */

/**
 * @template T
 * @param {Registry<T>} registry
 * @param {string} name
 * @returns {T | undefined}
 */
export const lookup = (registry, name) =>
  typeof registry === 'function' ? registry(name) : Object.hasOwn(registry, name) ? registry[name] : undefined;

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
 * @property {Registry<HeaderFactory>} headers Cabeceras propias, por nombre.
 * @property {(error: unknown) => void} onError Recibe los errores de las
 *   cabeceras propias.
 * @property {import('../lifecycle/decorations.js').Decorations<GroupHeader>} [decorations]
 *   Conjunto en el que se apunta cada cabecera, para quien les añade acciones.
 */

/** @type {Insets} */
const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/** Controles de una cabecera que se pulsan: desde ellos no empieza un arrastre. */
const INTERACTIVE = 'button, a, input, select, textarea';

/** @param {Element} element */
const asHTMLElement = (element) => /** @type {HTMLElement} */ (element);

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
  /** @type {string} */
  #groupId;
  /** Nombre de la cabecera en uso; `none` si no hay. @type {string | null} */
  #kind = null;
  /** @type {HeaderRenderer | null} */
  #header = null;
  /** @type {HTMLElement | null} */
  #headerSlot = null;
  /** @type {GroupHeader | null} */
  #decorated = null;
  /** @type {Insets | null} */
  #insets = null;

  /**
   * @param {GroupNode} group
   * @param {GroupViewOptions} options
   */
  constructor(group, options) {
    this.#options = options;
    this.#groupId = group.id;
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

  /** `true` si el grupo tiene cabecera, sea la de pestañas o una propia. */
  get hasHeader() {
    return this.#header !== null;
  }

  /**
   * `true` si el grupo intercambia en lugar de apilar: no tiene cabecera, o
   * la que tiene lo pide con `swap`.
   */
  get swaps() {
    return this.#header === null || this.#header.swap === true;
  }

  /**
   * Pestañas de la cabecera: sus elementos con `data-panel-id`, en el orden
   * en que están en el DOM. Vale igual para una cabecera propia.
   *
   * @returns {HTMLElement[]}
   */
  get tabs() {
    return this.#headerSlot ? [...this.#headerSlot.querySelectorAll('[data-panel-id]')].map(asHTMLElement) : [];
  }

  /**
   * El grupo ha cambiado de tamaño: los márgenes se vuelven a medir la
   * próxima vez que se pidan, y la cabecera se entera.
   */
  invalidateInsets() {
    this.#insets = null;
    safely(() => this.#header?.resize?.(), this.#options.onError);
  }

  /**
   * Refleja el grupo. Cambia de cabecera si el grupo pide otra.
   *
   * @param {GroupNode} group
   */
  update(group) {
    const { header, headers, onError } = this.#options;
    const wanted = group.header ?? header;
    const factory = wanted === 'none' ? undefined : safely(() => lookup(headers, wanted), onError);
    // Un nombre desconocido se queda con las pestañas: es mejor que un grupo
    // del que no se puede cerrar ni elegir nada.
    const kind = wanted === 'none' || factory ? wanted : 'tabs';

    if (kind === this.#kind) {
      safely(() => this.#header?.update?.(group), onError);
    } else {
      this.#removeHeader();
      this.#kind = kind;
      this.element.dataset.header = kind;
      if (kind !== 'none') this.#addHeader(factory ?? createTabsHeader, group);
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
    const { dock, onError, decorations } = this.#options;
    const { ownerDocument } = this.element;
    const actions = ownerDocument.createElement('div');
    actions.className = 'dock-group-actions';
    const header = safely(() => {
      const created = factory({ group, dock, actions });
      // Mejor avisar aquí que fallar al colocarla, a mitad del pintado.
      if (!created?.element) throw new TypeError('La cabecera no ha devuelto `element`');
      return created;
    }, onError);
    if (!header) return;

    const slot = ownerDocument.createElement('div');
    slot.className = 'dock-group-header';
    slot.append(header.element, actions);
    slot.addEventListener('pointerdown', this.#onHeaderPointerDown);
    this.element.insertBefore(slot, this.body);

    this.#header = header;
    this.#headerSlot = slot;
    this.#decorated = { groupId: this.#groupId, actions };
    decorations?.add(this.#decorated);
  }

  #removeHeader() {
    const header = this.#header;
    if (this.#decorated) this.#options.decorations?.remove(this.#decorated);
    this.#decorated = null;
    this.#header = null;
    this.#headerSlot?.remove();
    this.#headerSlot = null;
    if (header) safely(() => header.dispose?.(), this.#options.onError);
  }

  /**
   * Arrastrar la cabecera mueve el grupo; arrastrar una de sus pestañas, ese
   * panel. La cabecera lo evita con `preventDefault()`: su listener va antes
   * que este.
   *
   * @param {PointerEvent} event
   */
  #onHeaderPointerDown = (event) => {
    // No usa `instanceof`: el evento puede venir de otra ventana.
    const origin = /** @type {Partial<Element> | null} */ (event.target);
    if (event.defaultPrevented || origin?.closest?.(INTERACTIVE)) return;

    const tab = origin?.closest?.('[data-panel-id]');
    // Solo cuenta una pestaña de esta cabecera: si el dock está dentro de un
    // panel de otro dock, ese panel también lleva `data-panel-id`.
    const panelId = tab && this.#headerSlot?.contains(tab) ? asHTMLElement(tab).dataset.panelId : undefined;
    this.#options.dock.startDrag(event, panelId === undefined ? { groupId: this.#groupId } : { panelId });
  };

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
