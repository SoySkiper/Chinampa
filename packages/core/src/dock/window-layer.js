import { Grid } from '../grid/grid.js';
import { Decorations } from '../lifecycle/decorations.js';
import { Emitter } from '../lifecycle/emitter.js';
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
/** @typedef {import('./panel-layer.js').Slot} Slot */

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
 * @property {HTMLElement} element Hijo directo del elemento raíz del dock o,
 *   con `hosted`, de la raíz que la ventana tiene fuera de él.
 * @property {boolean} hosted Con `true`, la ventana no flota sobre el dock:
 *   se pinta fuera, en un sitio que ocupa entero, como una ventana popout.
 *   Desde dentro ni se mueve ni cambia de tamaño. No cambia mientras el marco
 *   exista: una ventana que entra en el dock o sale de él estrena marco.
 * @property {Rect} rect Sitio en el que está pintada, en píxeles desde la
 *   esquina del dock. Son las medidas de la ventana, ajustadas para que
 *   quepa, o el dock entero si tiene el grupo maximizado. Con `hosted`, es
 *   todo su sitio, desde la esquina de este. Vale cero mientras no hay
 *   tamaño.
 * @property {number} inset Alto, en píxeles, que el marco reserva arriba,
 *   por encima de sus grupos: es el sitio de una barra de la ventana. Lo fija
 *   quien pone la barra; por defecto, 0. Cuenta dentro del tamaño de la
 *   ventana: sus grupos se reparten lo que queda.
 * @property {Size} minimumSize Tamaño por debajo del cual sus grupos ya no
 *   caben, con `inset`.
 * @property {Size} maximumSize Tamaño del que la ventana no pasa, por el
 *   máximo de sus grupos, con `inset`. Es `Infinity` en el eje en el que
 *   alguno no lo tiene.
 */

/**
 * Añade algo al marco de cada ventana, como las asas para cambiarle el
 * tamaño. Se llama una vez por marco; lo que devuelve se libera cuando la
 * ventana desaparece.
 *
 * @typedef {(frame: WindowFrame) => Disposable | void} WindowDecorator
 */

/**
 * Sitio fuera del dock en el que se pinta una ventana.
 *
 * @typedef {Object} WindowHost
 * @property {HTMLElement} element Raíz: el marco de la ventana la ocupa
 *   entera. Puede ser de otro documento.
 * @property {HTMLElement} panels Capa en la que va el contenido de sus
 *   paneles.
 * @property {(group: GroupNode) => GridGroupView} createGroupView Crea la
 *   vista de un grupo que se pinta en ella.
 */

/**
 * Raíz de una ventana que se pinta fuera del dock, con lo que el arrastre
 * necesita para soltar en ella.
 *
 * @typedef {Object} WindowSurface
 * @property {HTMLElement} element
 * @property {string} windowId Ventana que la ocupa entera.
 * @property {() => GridRender | null} getRender Lo último que se ha pintado
 *   en ella.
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
 * @property {string} [label] Nombre, para un lector de pantalla, del marco
 *   de cada ventana que flota sobre el dock.
 * @property {(error: unknown) => void} onError Recibe los errores de los
 *   decoradores.
 * @property {() => void} [onDidInset] Un marco ha cambiado su `inset` y ya
 *   está pintado con él.
 */

/**
 * @typedef {Object} Entry
 * @property {WindowFrame} frame
 * @property {Grid} grid Pinta el árbol de la ventana dentro del marco.
 * @property {GridRender | null} render Lo último que ha pintado.
 * @property {number} z Nivel del marco. El contenido va uno por encima.
 * @property {boolean} hidden La tapa un grupo maximizado que no es suyo.
 * @property {boolean} stale El grid tiene que ajustarse aunque el marco no
 *   haya cambiado de tamaño.
 * @property {Hosting | undefined} hosting Dónde se pinta, si no es en el dock.
 */

/**
 * @typedef {Object} Hosting
 * @property {WindowHost} host
 * @property {number} width Tamaño de la raíz. Es 0 mientras no se sabe.
 * @property {number} height
 * @property {boolean} laidOut
 */

/** Nivel de la primera ventana, por encima de todo el layout principal. */
const BASE_LEVEL = 10;

/** Niveles que ocupa cada ventana: su marco, su contenido y sus sashes. */
const LEVELS = 3;

/** @type {Rect} */
const NO_RECT = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/**
 * Sitio de los grupos de una ventana: el del marco, sin lo que reserva arriba.
 *
 * @param {WindowFrame} frame
 * @returns {Rect}
 */
const inner = ({ rect, inset }) =>
  inset ? { x: rect.x, y: rect.y + inset, width: rect.width, height: Math.max(0, rect.height - inset) } : rect;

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
 * @param {Size} [maximum] Tamaño del que no pasa. Si es menor que el mínimo,
 *   manda el mínimo.
 * @returns {Rect} En píxeles enteros.
 */
export function fitWindow(bounds, width, height, minimum = { width: 0, height: 0 }, maximum) {
  const fittedWidth = Math.round(Math.max(minimum.width, Math.min(bounds.width, width, maximum?.width ?? Infinity)));
  const fittedHeight = Math.round(
    Math.max(minimum.height, Math.min(bounds.height, height, maximum?.height ?? Infinity)),
  );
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
 *
 * Con `host`, una ventana se pinta fuera del dock: su marco ocupa entera la
 * raíz que se le da, que puede ser de otro documento, y el contenido de sus
 * paneles va en la capa de esa raíz. Es lo que hace una ventana popout. Lo
 * que pasa en el dock no la oculta, y lo que se maximiza en ella no oculta al
 * dock: un grupo maximizado ocupa el sitio en el que se pinta.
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
  /** Id de ventana → dónde se pinta, si no es en el dock. @type {Map<string, Hosting>} */
  #hostings = new Map();
  /** @type {Decorations<WindowFrame>} */
  #decorations;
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
    this.#decorations = new Decorations(options.onError);
    this.#locked = options.locked ?? false;

    const { model } = options;
    this.#model = {
      get state() {
        return model.state;
      },
      dispatch: (command, gesture) => model.dispatch(command, gesture),
      createGesture: () => model.createGesture(),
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
   * Ventanas del dock en las que se puede soltar, de la de más arriba a la
   * de más abajo. Las que aún no tienen sitio, las que están ocultas y las
   * que se pintan fuera no cuentan.
   *
   * @returns {WindowArea[]}
   */
  get areas() {
    /** @type {WindowArea[]} */
    const areas = [];
    for (const { id } of this.#options.model.state.windows) {
      const entry = this.#entries.get(id);
      const render = entry?.render;
      if (entry && !entry.hosting && !entry.hidden && render?.layout) {
        areas.unshift({ windowId: id, rect: inner(entry.frame), render, layoutOf: (state) => entry.grid.layoutOf(state) });
      }
    }
    return areas;
  }

  /**
   * Raíces de las ventanas que se pintan fuera del dock.
   *
   * @returns {WindowSurface[]}
   */
  get surfaces() {
    /** @type {WindowSurface[]} */
    const surfaces = [];
    for (const entry of this.#entries.values()) {
      const element = entry.hosting?.host.element;
      if (element) surfaces.push({ element, windowId: entry.frame.id, getRender: () => entry.render });
    }
    return surfaces;
  }

  /**
   * Grupo maximizado que cuenta en el dock: el del estado, salvo que esté en
   * una ventana que se pinta fuera. Ese solo lo está en ella.
   *
   * @param {LayoutState} state
   * @returns {string | null}
   */
  maximizedOf(state) {
    const id = state.maximizedGroupId;
    const owner = id === null ? undefined : getWindowOf(state, id);
    return owner && this.#hostings.has(owner.id) ? null : id;
  }

  /**
   * Pinta una ventana fuera del dock, dentro de `host`. Vale aunque la
   * ventana aún no exista: se pinta ahí en cuanto aparezca.
   *
   * @param {string} windowId
   * @param {WindowHost} host
   * @returns {Disposable & { layout: (width: number, height: number) => void }}
   *   `layout` ajusta la ventana al tamaño de su raíz. Al liberarlo, la
   *   ventana vuelve al dock.
   */
  host(windowId, host) {
    /** @type {Hosting} */
    const hosting = { host, width: 0, height: 0, laidOut: false };
    // Una ventana se pinta en un solo sitio: el último que se pide.
    this.#hostings.set(windowId, hosting);
    this.sync();

    return {
      layout: (width, height) => {
        hosting.width = width;
        hosting.height = height;
        hosting.laidOut = true;
        if (this.#hostings.get(windowId) === hosting) this.#place();
      },
      dispose: () => {
        if (this.#hostings.get(windowId) !== hosting) return;
        this.#hostings.delete(windowId);
        this.sync();
      },
    };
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
      const { id } = entry.frame;
      // La que cambia de sitio estrena marco, como la que aparece.
      if (!alive.has(id) || entry.hosting !== this.#hostings.get(id)) this.#remove(entry);
    }
    for (const item of windows) {
      if (!this.#entries.has(item.id)) this.#create(item);
    }
    this.#place();
  }

  /**
   * Vuelve a pintar las ventanas. Hay que llamarlo cuando cambia algo que no
   * ven por sí mismas, como los límites de tamaño de sus grupos.
   */
  refresh() {
    for (const entry of this.#entries.values()) entry.stale = true;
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
   * Añade a `slots` el hueco de cada grupo que está en una ventana, con el
   * nivel al que va su contenido: en coordenadas del dock o, si la ventana se
   * pinta fuera, en las de su raíz y con la capa de esta.
   *
   * @param {Map<string, Slot>} slots Id de grupo → su hueco.
   */
  collect(slots) {
    for (const { frame, render, z, hosting } of this.#entries.values()) {
      for (const [id, cell] of render?.layout?.groups ?? []) {
        slots.set(id, {
          x: frame.rect.x + cell.x,
          y: frame.rect.y + frame.inset + cell.y,
          width: cell.width,
          height: cell.height,
          z: z + 1,
          layer: hosting?.host.panels,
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
   * @param {boolean} [floating] Con `true`, como si su ventana flotara sobre
   *   el dock aunque ahora se pinte fuera: es lo que le espera a la que deja
   *   de ser popout. El hueco es el de la ventana entera.
   * @returns {Rect | undefined} En coordenadas del dock o, si la ventana se
   *   pinta fuera, en las de su raíz. `undefined` si el grupo no está en una
   *   ventana, si no se vería o si aún no hay tamaño.
   */
  rectOf(state, groupId, floating = false) {
    const owner = getWindowOf(state, groupId);
    if (!owner) return undefined;

    const entry = this.#entries.get(owner.id);
    const hosted = this.#hostings.has(owner.id);
    // Fuera del dock, la ventana ocupa su raíz entera: el hueco es el de su grid.
    if (hosted && !floating) return entry?.grid.layoutOf(state)?.groups.get(groupId);
    if (!this.#laidOut) return undefined;
    // Con un grupo maximizado solo se ve él, y ocupa todo el dock.
    const solo = this.maximizedOf(state);
    if (solo !== null) return solo === groupId ? this.#whole() : undefined;

    // Una ventana que aún no flota, porque no existe o porque se pinta fuera:
    // lo que cae en ella la ocupa entera.
    if (!entry || hosted) {
      return fitWindow(owner, this.#width, this.#height, entry?.frame.minimumSize, entry?.frame.maximumSize);
    }

    const cell = entry.grid.layoutOf(state)?.groups.get(groupId);
    if (!cell) return undefined;

    // Dónde estaría la ventana, no dónde está: puede que en `state` se mueva.
    const { frame } = entry;
    const rect = fitWindow(owner, this.#width, this.#height, frame.minimumSize, frame.maximumSize);
    return { x: rect.x + cell.x, y: rect.y + frame.inset + cell.y, width: cell.width, height: cell.height };
  }

  /**
   * Aplica `decorator` al marco de cada ventana, a las que hay y a las que
   * vengan.
   *
   * @param {WindowDecorator} decorator
   * @returns {Disposable} Lo retira de todos los marcos.
   */
  decorate(decorator) {
    return this.#decorations.decorate(decorator);
  }

  /** Retira los marcos y destruye las vistas de sus grupos. */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#onDidChange.dispose();
    for (const entry of [...this.#entries.values()]) this.#remove(entry);
    this.#decorations.dispose();
    this.#hostings.clear();
  }

  /** @param {LayoutWindow} item */
  #create(item) {
    const { id } = item;
    const hosting = this.#hostings.get(id);
    const container = hosting?.host.element ?? this.#container;
    const element = container.ownerDocument.createElement('div');
    element.className = 'dock-window';
    element.dataset.windowId = id;
    // La que se pinta fuera ya es una ventana para el sistema, con su título.
    if (!hosting && this.#options.label) {
      element.setAttribute('role', 'group');
      element.setAttribute('aria-label', this.#options.label);
    }
    // En su propia raíz, el marco va delante de la capa de paneles, como el
    // layout principal en el dock: es el orden en que los recorre el tabulador.
    container.insertBefore(element, hosting ? container.firstChild : null);

    const grid = new Grid(element, {
      model: this.#model,
      createGroupView: hosting?.host.createGroupView ?? this.#options.createGroupView,
      getRoot: (state) => findWindow(state, id)?.root ?? null,
      getMaximized: hosting
        ? (state) => {
            // Fuera del dock solo cuenta el grupo maximizado que es suyo.
            const maximized = state.maximizedGroupId;
            return maximized !== null && getWindowOf(state, maximized)?.id === id ? maximized : null;
          }
        : (state) => this.maximizedOf(state),
      locked: this.#locked,
      sashLabel: this.#options.sashLabel,
    });

    let inset = 0;
    /** Suma el sitio de la barra al alto de un tamaño del grid. @param {Size} size */
    const withInset = (size) => (inset ? { width: size.width, height: size.height + inset } : size);
    const place = () => {
      if (this.#disposed || this.#entries.get(id) !== entry) return;

      this.#place();
      this.#options.onDidInset?.();
    };

    /** @type {Entry} */
    const entry = {
      frame: {
        id,
        element,
        hosted: hosting !== undefined,
        rect: NO_RECT,
        get inset() {
          return inset;
        },
        set inset(value) {
          if (value === inset) return;

          inset = value;
          // El grid ocupa lo que queda del marco por debajo.
          element.style.paddingTop = `${value}px`;
          entry.stale = true;
          place();
        },
        get minimumSize() {
          return withInset(grid.minimumSize);
        },
        get maximumSize() {
          return withInset(grid.maximumSize);
        },
      },
      grid,
      render: null,
      z: -1,
      hidden: false,
      stale: false,
      hosting,
    };
    grid.onDidRender((render) => {
      entry.render = render;
    });
    this.#entries.set(id, entry);
    this.#decorations.add(entry.frame);
  }

  /** @param {Entry} entry */
  #remove(entry) {
    this.#entries.delete(entry.frame.id);
    this.#decorations.remove(entry.frame);
    entry.grid.dispose();
    entry.frame.element.remove();
    entry.hosting?.host.element.classList.remove('dock-maximized');
  }

  /** El dock entero. @returns {Rect} */
  #whole() {
    return { x: 0, y: 0, width: this.#width, height: this.#height };
  }

  /** Da a cada marco su nivel y, si donde se pinta ya tiene tamaño, su sitio. */
  #place() {
    const { state } = this.#options.model;
    const active = state.activeGroupId === null ? undefined : getWindowOf(state, state.activeGroupId);
    // El grupo maximizado es el que tiene el foco: si está en una ventana, es
    // la activa.
    const solo = this.maximizedOf(state) !== null;

    state.windows.forEach((item, index) => {
      const entry = this.#entries.get(item.id);
      if (!entry) return;

      const { frame, grid, hosting } = entry;
      const { style, classList } = frame.element;
      // El orden de la lista es el de apilamiento: la última queda encima.
      const z = BASE_LEVEL + LEVELS * index;
      if (entry.z !== z) {
        entry.z = z;
        style.setProperty('--dock-window-z', String(z));
      }
      classList.toggle('dock-window-active', item === active);
      // Fuera del dock, ni lo que se maximiza en él la oculta ni ella oculta
      // a las demás.
      const maximized = item === active && (hosting ? state.maximizedGroupId !== null : solo);
      entry.hidden = !hosting && solo && !maximized;
      classList.toggle('dock-window-maximized', maximized);
      classList.toggle('dock-window-hidden', entry.hidden);
      hosting?.host.element.classList.toggle('dock-maximized', maximized);
      if (!(hosting ? hosting.laidOut : this.#laidOut)) return;

      const previous = frame.rect;
      const first = previous === NO_RECT;
      const rect = hosting
        ? { x: 0, y: 0, width: hosting.width, height: hosting.height }
        : maximized
          ? this.#whole()
          : fitWindow(item, this.#width, this.#height, frame.minimumSize, frame.maximumSize);
      frame.rect = rect;
      if (first || previous.x !== rect.x) style.left = `${rect.x}px`;
      if (first || previous.y !== rect.y) style.top = `${rect.y}px`;
      if (first || previous.width !== rect.width) style.width = `${rect.width}px`;
      if (first || previous.height !== rect.height) style.height = `${rect.height}px`;
      if (first || entry.stale || previous.width !== rect.width || previous.height !== rect.height) {
        entry.stale = false;
        grid.layout(rect.width, Math.max(0, rect.height - frame.inset));
      }
    });
  }
}
