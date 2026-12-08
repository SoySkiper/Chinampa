import { Grid } from '../grid/grid.js';
import { toDisposable } from '../lifecycle/disposable.js';
import { Emitter } from '../lifecycle/emitter.js';
import { safely } from '../lifecycle/safely.js';
import { findWindow, getWindowOf } from '../model/layout.js';

/** @typedef {import('../grid/geometry.js').GridLayout} GridLayout */
/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../grid/grid.js').GridGroupView} GridGroupView */
/** @typedef {import('../grid/grid.js').GridModel} GridModel */
/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('../model/layout-model.js').LayoutChange} LayoutChange */
/** @typedef {import('../model/layout-model.js').LayoutModel} LayoutModel */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').LayoutWindow} LayoutWindow */
/** @typedef {import('../model/layout.js').WindowBounds} WindowBounds */

/**
 * @typedef {Object} Size
 * @property {number} width
 * @property {number} height
 */

/**
 * Marco de una ventana: el elemento que la pinta y el sitio que ocupa.
 *
 * @typedef {Object} WindowFrame
 * @property {string} id Id de la ventana en el layout.
 * @property {HTMLElement} element Hijo directo del elemento raíz del dock.
 * @property {Rect} rect Sitio en el que está pintada, en píxeles desde la
 *   esquina del dock. Son las medidas de la ventana, ajustadas para que
 *   quepa, o el dock entero si tiene el grupo maximizado. Vale cero mientras
 *   el dock no tiene tamaño.
 * @property {Size} minimumSize Tamaño por debajo del cual sus grupos ya no
 *   caben.
 */

/**
 * Añade algo al marco de cada ventana, como las asas para cambiarle el
 * tamaño. Se llama una vez por marco; lo que devuelve se libera cuando la
 * ventana desaparece.
 *
 * @typedef {(frame: WindowFrame) => Disposable | void} WindowDecorator
 */

/**
 * Hueco de un grupo, con el nivel al que se apila el contenido que va encima.
 *
 * @typedef {Rect & { z?: number }} Slot
 */

/**
 * Lo que el arrastre necesita de una ventana para soltar dentro de ella.
 *
 * @typedef {Object} WindowArea
 * @property {string} windowId
 * @property {Rect} rect Sitio de la ventana, en coordenadas del dock.
 * @property {GridRender} render Lo último que se ha pintado en ella.
 * @property {(state: LayoutState) => GridLayout | null} layoutOf Geometría
 *   que tendría su árbol en ese estado, con el tamaño que tiene ahora.
 */

/**
 * @typedef {Object} WindowLayerOptions
 * @property {LayoutModel} model
 * @property {(group: GroupNode) => GridGroupView} createGroupView Crea la
 *   vista de un grupo, igual que para el layout principal.
 * @property {boolean} [locked] Si es `true`, los sashes no se pueden
 *   arrastrar.
 * @property {string} [sashLabel] Nombre de los sashes para un lector de
 *   pantalla.
 * @property {(error: unknown) => void} onError Recibe los errores de los
 *   decoradores.
 */

/**
 * @typedef {Object} Entry
 * @property {WindowFrame} frame
 * @property {Grid} grid Pinta el árbol de la ventana dentro del marco.
 * @property {GridRender | null} render Lo último que ha pintado.
 * @property {number} z Nivel del marco. El contenido va uno por encima.
 * @property {boolean} hidden La tapa un grupo maximizado que no es suyo.
 * @property {Map<WindowDecorator, Disposable | void>} decorations
 */

/** Nivel de la primera ventana, por encima de todo el layout principal. */
const BASE_LEVEL = 10;

/** Niveles que ocupa cada ventana: su marco, su contenido y sus sashes. */
const LEVELS = 3;

/** @type {Rect} */
const NO_RECT = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/**
 * Sitio en el que se pinta una ventana dentro de un hueco de `width` ×
 * `height`: entera dentro de él, con el tamaño que pide si cabe.
 *
 * No cambia las medidas de la ventana, solo cómo se pintan: si el hueco
 * vuelve a crecer, la ventana recupera su sitio.
 *
 * @param {WindowBounds} bounds
 * @param {number} width
 * @param {number} height
 * @param {Size} [minimum] Tamaño del que la ventana no baja, quepa o no.
 * @returns {Rect} En píxeles enteros.
 */
export function fitWindow(bounds, width, height, minimum = { width: 0, height: 0 }) {
  const fittedWidth = Math.round(Math.max(minimum.width, Math.min(bounds.width, width)));
  const fittedHeight = Math.round(Math.max(minimum.height, Math.min(bounds.height, height)));
  return {
    x: Math.round(Math.max(0, Math.min(bounds.x, width - fittedWidth))),
    y: Math.round(Math.max(0, Math.min(bounds.y, height - fittedHeight))),
    width: fittedWidth,
    height: fittedHeight,
  };
}

/**
 * Pinta las ventanas del layout: un marco por cada una, que flota sobre el
 * layout principal, con un grid dentro para su árbol.
 *
 * El marco solo tiene las vistas de los grupos. El contenido de los paneles
 * sigue en la capa de paneles del dock, que lo coloca encima: por eso un
 * panel que pasa a una ventana, o que vuelve de ella, no cambia de padre en
 * el DOM y su iframe no se recarga.
 *
 * No se suscribe al modelo: el dock le avisa con `sync`, antes de que se
 * pinte el layout principal. Así, cuando el dock coloca el contenido de los
 * paneles, las ventanas ya están en su sitio.
 *
 * Con un grupo maximizado solo se ve la ventana que lo tiene, si está en
 * una, y ocupa todo el dock. Las demás se ocultan.
 */
export class WindowLayer {
  /** @type {HTMLElement} */
  #container;
  /** @type {WindowLayerOptions} */
  #options;
  /** Modelo que ven los grids de las ventanas: cambia cuando lo dice `sync`. @type {GridModel} */
  #model;
  /** @type {Emitter<LayoutChange>} */
  #onDidChange = new Emitter();
  /** Id de ventana → lo que la pinta. @type {Map<string, Entry>} */
  #entries = new Map();
  /** @type {Set<WindowDecorator>} */
  #decorators = new Set();
  #locked = false;
  #width = 0;
  #height = 0;
  #laidOut = false;
  #disposed = false;

  /**
   * @param {HTMLElement} container Elemento raíz del dock.
   * @param {WindowLayerOptions} options
   */
  constructor(container, options) {
    this.#container = container;
    this.#options = options;
    this.#locked = options.locked ?? false;

    const { model } = options;
    this.#model = {
      get state() {
        return model.state;
      },
      dispatch: (command) => model.dispatch(command),
      onDidChange: this.#onDidChange.on,
    };
    this.sync();
  }

  /** Cuántas ventanas hay pintadas. */
  get size() {
    return this.#entries.size;
  }

  get locked() {
    return this.#locked;
  }

  /** Bloquea o desbloquea los sashes de dentro de las ventanas. */
  set locked(value) {
    this.#locked = value;
    for (const { grid } of this.#entries.values()) grid.locked = value;
  }

  /**
   * Ventanas en las que se puede soltar, de la de más arriba a la de más
   * abajo. Las que aún no tienen sitio y las que están ocultas no cuentan.
   *
   * @returns {WindowArea[]}
   */
  get areas() {
    /** @type {WindowArea[]} */
    const areas = [];
    for (const { id } of this.#options.model.state.windows) {
      const entry = this.#entries.get(id);
      const render = entry?.render;
      if (entry && !entry.hidden && render?.layout) {
        areas.unshift({ windowId: id, rect: entry.frame.rect, render, layoutOf: (state) => entry.grid.layoutOf(state) });
      }
    }
    return areas;
  }

  /**
   * Refleja las ventanas del estado actual del modelo: crea los marcos que
   * faltan, retira los que sobran y vuelve a pintar los demás.
   *
   * @param {LayoutChange} [change] El cambio del modelo que lo provoca.
   */
  sync(change) {
    if (this.#disposed) return;

    // Primero las que ya existen: una vista que pasa de una ventana a otra
    // se crea en la nueva antes de retirar el marco de la anterior.
    if (change) this.#onDidChange.emit(change);

    const { windows } = this.#options.model.state;
    const alive = new Set(windows.map((item) => item.id));
    for (const entry of [...this.#entries.values()]) {
      if (!alive.has(entry.frame.id)) this.#remove(entry);
    }
    for (const item of windows) {
      if (!this.#entries.has(item.id)) this.#create(item);
    }
    this.#place();
  }

  /**
   * Ajusta las ventanas al tamaño del dock.
   *
   * @param {number} width
   * @param {number} height
   */
  layout(width, height) {
    this.#width = width;
    this.#height = height;
    this.#laidOut = true;
    this.#place();
  }

  /**
   * Añade a `slots` el hueco de cada grupo que está en una ventana, en
   * coordenadas del dock y con el nivel al que va su contenido.
   *
   * @param {Map<string, Slot>} slots Id de grupo → su hueco.
   */
  collect(slots) {
    for (const { frame, render, z } of this.#entries.values()) {
      for (const [id, cell] of render?.layout?.groups ?? []) {
        slots.set(id, {
          x: frame.rect.x + cell.x,
          y: frame.rect.y + cell.y,
          width: cell.width,
          height: cell.height,
          z: z + 1,
        });
      }
    }
  }

  /**
   * Hueco que tendría un grupo en `state`, si está en una ventana. Sirve
   * para enseñar dónde caería algo antes de moverlo.
   *
   * @param {LayoutState} state
   * @param {string} groupId
   * @returns {Rect | undefined} En coordenadas del dock. `undefined` si el
   *   grupo no está en una ventana o el dock aún no tiene tamaño.
   */
  rectOf(state, groupId) {
    const owner = getWindowOf(state, groupId);
    if (!owner || !this.#laidOut) return undefined;
    // Con un grupo maximizado solo se ve él, y ocupa todo el dock.
    if (state.maximizedGroupId !== null) {
      return state.maximizedGroupId === groupId ? this.#whole() : undefined;
    }

    const entry = this.#entries.get(owner.id);
    // Una ventana que aún no existe: lo que cae en ella la ocupa entera.
    if (!entry) return fitWindow(owner, this.#width, this.#height);

    const cell = entry.grid.layoutOf(state)?.groups.get(groupId);
    if (!cell) return undefined;

    // Dónde estaría la ventana, no dónde está: puede que en `state` se mueva.
    const rect = fitWindow(owner, this.#width, this.#height, entry.grid.minimumSize);
    return { x: rect.x + cell.x, y: rect.y + cell.y, width: cell.width, height: cell.height };
  }

  /**
   * Aplica `decorator` al marco de cada ventana, a las que hay y a las que
   * vengan.
   *
   * @param {WindowDecorator} decorator
   * @returns {Disposable} Lo retira de todos los marcos.
   */
  decorate(decorator) {
    this.#decorators.add(decorator);
    for (const entry of this.#entries.values()) this.#decorateEntry(entry, decorator);

    return toDisposable(() => {
      this.#decorators.delete(decorator);
      for (const entry of this.#entries.values()) this.#undecorate(entry, decorator);
    });
  }

  /** Retira los marcos y destruye las vistas de sus grupos. */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#onDidChange.dispose();
    this.#decorators.clear();
    for (const entry of [...this.#entries.values()]) this.#remove(entry);
  }

  /** @param {LayoutWindow} item */
  #create(item) {
    const { id } = item;
    const element = this.#container.ownerDocument.createElement('div');
    element.className = 'dock-window';
    element.dataset.windowId = id;
    this.#container.appendChild(element);

    const grid = new Grid(element, {
      model: this.#model,
      createGroupView: this.#options.createGroupView,
      getRoot: (state) => findWindow(state, id)?.root ?? null,
      locked: this.#locked,
      sashLabel: this.#options.sashLabel,
    });

    /** @type {Entry} */
    const entry = {
      frame: {
        id,
        element,
        rect: NO_RECT,
        get minimumSize() {
          return grid.minimumSize;
        },
      },
      grid,
      render: null,
      z: -1,
      hidden: false,
      decorations: new Map(),
    };
    grid.onDidRender((render) => {
      entry.render = render;
    });
    this.#entries.set(id, entry);
    for (const decorator of this.#decorators) this.#decorateEntry(entry, decorator);
  }

  /** @param {Entry} entry */
  #remove(entry) {
    this.#entries.delete(entry.frame.id);
    for (const decorator of [...entry.decorations.keys()]) this.#undecorate(entry, decorator);
    entry.grid.dispose();
    entry.frame.element.remove();
  }

  /**
   * @param {Entry} entry
   * @param {WindowDecorator} decorator
   */
  #decorateEntry(entry, decorator) {
    entry.decorations.set(
      decorator,
      safely(() => decorator(entry.frame), this.#options.onError),
    );
  }

  /**
   * @param {Entry} entry
   * @param {WindowDecorator} decorator
   */
  #undecorate(entry, decorator) {
    const decoration = entry.decorations.get(decorator);
    entry.decorations.delete(decorator);
    if (decoration) safely(() => decoration.dispose(), this.#options.onError);
  }

  /** El dock entero. @returns {Rect} */
  #whole() {
    return { x: 0, y: 0, width: this.#width, height: this.#height };
  }

  /** Da a cada marco su nivel y, si el dock ya tiene tamaño, su sitio. */
  #place() {
    const { state } = this.#options.model;
    const active = state.activeGroupId === null ? undefined : getWindowOf(state, state.activeGroupId);
    // El grupo maximizado es el que tiene el foco: si está en una ventana, es
    // la activa.
    const solo = state.maximizedGroupId !== null;

    state.windows.forEach((item, index) => {
      const entry = this.#entries.get(item.id);
      if (!entry) return;

      const { frame, grid } = entry;
      const { style, classList } = frame.element;
      // El orden de la lista es el de apilamiento: la última queda encima.
      const z = BASE_LEVEL + LEVELS * index;
      if (entry.z !== z) {
        entry.z = z;
        style.setProperty('--dock-window-z', String(z));
      }
      classList.toggle('dock-window-active', item === active);
      const maximized = solo && item === active;
      entry.hidden = solo && !maximized;
      classList.toggle('dock-window-maximized', maximized);
      classList.toggle('dock-window-hidden', entry.hidden);
      if (!this.#laidOut) return;

      const previous = frame.rect;
      const first = previous === NO_RECT;
      const rect = maximized ? this.#whole() : fitWindow(item, this.#width, this.#height, grid.minimumSize);
      frame.rect = rect;
      if (first || previous.x !== rect.x) style.left = `${rect.x}px`;
      if (first || previous.y !== rect.y) style.top = `${rect.y}px`;
      if (first || previous.width !== rect.width) style.width = `${rect.width}px`;
      if (first || previous.height !== rect.height) style.height = `${rect.height}px`;
      if (first || previous.width !== rect.width || previous.height !== rect.height) {
        grid.layout(rect.width, rect.height);
      }
    });
  }
}
