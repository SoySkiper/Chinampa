import { toDisposable } from '../lifecycle/disposable.js';
import { applyCommand } from '../model/commands.js';
import { findGroup, findPanel, findWindow, getWindowOf } from '../model/layout.js';
import { edgeAt, slotAt, zoneAt } from './drop-zones.js';

/** @typedef {import('../dock/group-view.js').Insets} Insets */
/** @typedef {import('../dock/window-layer.js').WindowArea} WindowArea */
/** @typedef {import('../grid/geometry.js').GridLayout} GridLayout */
/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('../model/commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('../model/commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('../model/layout-model.js').LayoutModel} LayoutModel */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').NewPanel} NewPanel */

/**
 * Lo que se arrastra: un panel del layout, un grupo con todos sus paneles o
 * un panel nuevo, que se añade al layout al soltarlo.
 *
 * @typedef {{ panelId: string } | { groupId: string } | { panel: NewPanel }} DragSource
 */

/**
 * Lo que el arrastre necesita saber de la vista de un grupo.
 *
 * @typedef {Object} DragGroupView
 * @property {boolean} hasHeader
 * @property {boolean} swaps `true` si el grupo intercambia en lugar de
 *   apilar: no tiene cabecera, o la que tiene lo pide.
 * @property {Insets} insets Márgenes del contenido dentro del hueco del grupo.
 * @property {HTMLElement[]} tabs Pestañas de la cabecera, en el orden en que
 *   se ven. Cada una lleva en `data-panel-id` el id de su panel.
 */

/**
 * Lo que pasaría si lo que se arrastra se soltara donde está el puntero.
 *
 * @typedef {Object} DropCandidate
 * @property {DragSource} source Lo que se arrastra.
 * @property {LayoutCommand} command Comando que se despacharía al soltar.
 */

/**
 * Lo que se le pregunta a un `DropResolver` con cada movimiento del puntero.
 *
 * @typedef {Object} DropQuery
 * @property {DragSource} source Lo que se arrastra.
 * @property {LayoutState} state Estado del layout.
 * @property {number} x Posición del puntero, en píxeles desde la esquina del
 *   dock o, con `windowId`, desde la de la raíz de esa ventana.
 * @property {number} y
 * @property {string} [windowId] Ventana que se pinta fuera del dock, como una
 *   popout, y sobre cuya raíz está el puntero. Sin él, el puntero está sobre
 *   el dock o, para quien decide con `outside`, fuera de todo.
 * @property {number} screenX Posición del puntero en la pantalla.
 * @property {number} screenY
 * @property {boolean} shiftKey Si la tecla Mayús está pulsada.
 */

/**
 * Destino que propone un `DropResolver`.
 *
 * @typedef {Object} DropProposal
 * @property {string} key Nombre del destino. Mientras no cambie, no se vuelve
 *   a consultar `canDrop`, aunque `target` siga al puntero.
 * @property {LayoutTarget} target Dónde iría lo que se arrastra.
 */

/**
 * Decide dónde cae lo que se arrastra antes que el dock. Si devuelve un
 * destino, es el que vale; si no, el dock elige como siempre: el grupo o el
 * borde que haya bajo el puntero.
 *
 * @typedef {(query: DropQuery) => DropProposal | null | undefined | void} DropResolver
 */

/**
 * Raíz en la que pinta el dock: la suya o la de una ventana que se pinta
 * fuera de él, como una popout.
 *
 * @typedef {Object} DragSurface
 * @property {HTMLElement} element
 * @property {string} [windowId] Ventana que la ocupa entera. Sin él, es la
 *   raíz del dock.
 * @property {() => GridRender | null} getRender Lo último que se ha pintado
 *   en ella.
 */

/**
 * Lo que el arrastre necesita del dock.
 *
 * @typedef {Object} DragHost
 * @property {HTMLElement} element Elemento raíz del dock.
 * @property {LayoutModel} model
 * @property {() => GridRender | null} getRender Lo último que se ha pintado
 *   del layout principal.
 * @property {() => DragSurface[]} [getSurfaces] Raíces de las ventanas que se
 *   pintan fuera del dock.
 * @property {(state: LayoutState) => GridLayout | null} layoutOf Geometría que
 *   tendría el layout principal de ese estado con el tamaño actual del dock.
 * @property {() => WindowArea[]} [getWindows] Ventanas en las que se puede
 *   soltar, de la de más arriba a la de más abajo.
 * @property {(state: LayoutState, groupId: string, floating?: boolean) => Rect | undefined} [rectOf]
 *   Hueco que tendría en ese estado un grupo que está en una ventana, en
 *   coordenadas del dock o, si la ventana se pinta fuera, en las de su raíz.
 *   Con `floating`, el que tendría con su ventana flotando sobre el dock,
 *   aunque ahora se pinte fuera.
 * @property {(groupId: string) => DragGroupView | undefined} getGroupView
 * @property {(candidate: DropCandidate) => boolean} [canDrop] Con `false`,
 *   ese destino no admite soltar. Se consulta cuando cambia el destino, no
 *   con cada movimiento del puntero.
 * @property {(source: DragSource) => void} [onStart] La pulsación ha pasado a
 *   ser un arrastre.
 * @property {(source: DragSource, command: LayoutCommand | undefined) => void} [onEnd]
 *   El arrastre ha terminado: con el comando que se ha despachado, ya
 *   aplicado, o sin él si se ha cancelado o se ha soltado donde no se puede.
 */

/**
 * Dónde caería lo que se arrastra si se soltara ahora.
 *
 * @typedef {Object} Drop
 * @property {LayoutCommand} command Comando que se despacha al soltar.
 * @property {Rect | null} rect Sitio que se enseña, en coordenadas de
 *   `surface`. `null` si se suelta fuera de todas las ventanas: ahí no hay
 *   dónde enseñarlo.
 * @property {DragSurface} surface Raíz en la que se enseña.
 * @property {boolean} insert Si es `true`, `rect` es la marca entre dos
 *   pestañas; si no, el hueco que ocuparía lo que se arrastra.
 * @property {boolean} [free] Si es `true`, el sitio lo ha propuesto un
 *   `DropResolver` y puede seguir al puntero.
 */

/**
 * @typedef {Object} Session
 * @property {number} pointerId
 * @property {DragSource} source
 * @property {DragSurface} home Raíz en la que se pulsó: tiene el puntero
 *   mientras dura el arrastre.
 * @property {Document} doc Su documento. Sus eventos mueven el arrastre: los
 *   de la ventana de otro no llegan al del dock.
 * @property {number} originX Dónde se pulsó, en coordenadas de la ventana de
 *   `doc`.
 * @property {number} originY
 * @property {number} x Última posición del puntero, en esas coordenadas.
 * @property {number} y
 * @property {number} screenX La misma, en las de la pantalla.
 * @property {number} screenY
 * @property {boolean} shiftKey Si la tecla Mayús está pulsada.
 * @property {boolean} active Es `false` mientras el puntero no se ha movido lo
 *   bastante: hasta entonces es una pulsación, no un arrastre.
 * @property {Drop | null} drop
 * @property {{ key: string, render: GridRender, drop: Drop | null } | null} memo
 *   Último destino calculado: mientras el puntero sigue sobre él y el dock
 *   no se vuelve a pintar, vale el mismo resultado, sea un sitio o ninguno.
 */

/**
 * Raíz que hay bajo el puntero.
 *
 * @typedef {Object} Located
 * @property {DragSurface} surface
 * @property {number} x Posición del puntero, en coordenadas de esa raíz.
 * @property {number} y
 * @property {number} left Origen de esas coordenadas, en las de su ventana.
 * @property {number} top
 */

/** Píxeles que tiene que moverse el puntero para que la pulsación pase a ser un arrastre. */
const DRAG_THRESHOLD = 4;

/**
 * Ancho de la franja, junto a cada borde del dock o de una ventana, que
 * suelta en ese borde de todo lo que hay en él.
 */
const ROOT_EDGE = 16;

/**
 * @param {Rect} rect
 * @param {number} x
 * @param {number} y
 */
const contains = (rect, x, y) => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

/**
 * Origen de las coordenadas de una raíz, en las de su ventana: su esquina,
 * por dentro del borde.
 *
 * @param {HTMLElement} element
 */
function cornerOf(element) {
  const bounds = element.getBoundingClientRect();
  return { left: bounds.left + element.clientLeft, top: bounds.top + element.clientTop };
}

/**
 * @param {GridLayout} layout
 * @param {number} x
 * @param {number} y
 * @returns {string | undefined} Id del grupo cuyo hueco contiene el punto.
 */
function groupAt(layout, x, y) {
  for (const [id, rect] of layout.groups) {
    if (contains(rect, x, y)) return id;
  }
  return undefined;
}

/**
 * @param {LayoutNode | null | undefined} root Árbol de una ventana.
 * @param {DragSource} source
 * @returns {boolean} `true` si en la ventana no hay nada más que lo que se
 *   arrastra.
 */
function holdsOnly(root, source) {
  if (root?.type !== 'group') return false;
  if ('groupId' in source) return root.id === source.groupId;
  return 'panelId' in source && root.panels.length === 1 && root.panels[0].id === source.panelId;
}

/**
 * @param {DragSource} source
 * @param {LayoutTarget} target
 * @returns {LayoutCommand}
 */
function commandFor(source, target) {
  if ('panel' in source) return { type: 'addPanel', panel: source.panel, target };
  if ('panelId' in source) return { type: 'movePanel', panelId: source.panelId, target };
  return { type: 'moveGroup', groupId: source.groupId, target };
}

/**
 * Comando que intercambia lo que se arrastra con lo que hay en `group`.
 *
 * @param {DragSource} source
 * @param {GroupNode} group
 * @returns {LayoutCommand | undefined} `undefined` si no hay con qué: es un
 *   panel nuevo, o lo que se arrastra ya está en ese grupo.
 */
function swapFor(source, group) {
  if ('groupId' in source) {
    return source.groupId === group.id
      ? undefined
      : { type: 'swapGroups', groupId: source.groupId, withGroupId: group.id };
  }
  if ('panel' in source || group.panels.some((panel) => panel.id === source.panelId)) return undefined;
  return { type: 'swapPanels', panelId: source.panelId, withPanelId: group.activePanelId };
}

/**
 * Arrastre de paneles y grupos con el puntero.
 *
 * Empieza con `start`, desde un `pointerdown`, y pasa a ser un arrastre cuando
 * el puntero se aleja unos píxeles. Mientras dura no cambia nada del layout:
 * solo enseña dónde caería lo que se arrastra. El cambio es un único comando,
 * que se despacha al soltar.
 *
 * El destino se calcula con la geometría que ya tiene el dock, no mirando qué
 * elemento hay bajo el puntero. Y lo que se enseña sale de aplicar el comando
 * a una copia del estado: es exactamente el hueco que resultaría.
 *
 * El dock puede pintar en más de una raíz: la suya y la de cada ventana que
 * se pinta fuera, quizá en otra ventana del navegador. El arrastre empieza en
 * cualquiera y cae en la que haya bajo el puntero. Mientras dura, los eventos
 * solo llegan a la ventana en la que se pulsó: dónde está el puntero en otra
 * sale de su posición en la pantalla y de dónde está esa ventana, que es
 * exacto si el puntero ya ha pasado por ella (`calibrate`) y aproximado si
 * no. Con el zoom del navegador distinto del 100 %, no cuadra.
 */
export class DragController {
  /** @type {DragHost} */
  #host;
  /** Raíz del dock. @type {DragSurface} */
  #main;
  /** @type {Session | null} */
  #session = null;
  /** @type {HTMLElement | null} */
  #overlay = null;
  /** @type {HTMLElement | null} */
  #ghost = null;
  /** @type {Set<DropResolver>} */
  #resolvers = new Set();
  /** Los que deciden cuando el puntero está fuera de todo. @type {Set<DropResolver>} */
  #outside = new Set();
  /**
   * Ventana → cuánto hay de su esquina a la de su página, y cuándo se vio el
   * puntero en ella por última vez.
   *
   * @type {WeakMap<Window, { x: number, y: number, seen: number }>}
   */
  #frames = new WeakMap();
  #seen = 0;
  #enabled = true;
  #disposed = false;

  /** @param {DragHost} host */
  constructor(host) {
    this.#host = host;
    this.#main = { element: host.element, getRender: () => host.getRender() };
  }

  get enabled() {
    return this.#enabled;
  }

  /** Con `false` no empieza ningún arrastre, y el que haya en curso se cancela. */
  set enabled(value) {
    this.#enabled = value;
    if (!value) this.cancel();
  }

  /** `true` desde que la pulsación pasa a ser un arrastre hasta que se suelta o se cancela. */
  get dragging() {
    return this.#session?.active ?? false;
  }

  /**
   * Prepara un arrastre a partir de un `pointerdown`.
   *
   * @param {PointerEvent} event
   * @param {DragSource} source
   * @returns {boolean} `false` si no hay nada que arrastrar: el arrastre está
   *   desactivado, ya hay otro en curso, no es el botón principal o `source`
   *   no está en el layout.
   */
  start(event, source) {
    if (this.#disposed || !this.#enabled || this.#session) return false;
    if (event.button !== 0 || !this.#exists(source)) return false;

    // El arrastre es de la raíz en la que se pulsa. Lo que se pulsa fuera de
    // todas, como un botón de la página, es del dock.
    const target = /** @type {Node | null} */ (event.target);
    const home = this.#surfaces().find(({ element }) => element.contains(target)) ?? this.#main;
    const doc = home.element.ownerDocument;
    this.#session = {
      pointerId: event.pointerId,
      source,
      home,
      doc,
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      shiftKey: event.shiftKey,
      active: false,
      drop: null,
      memo: null,
    };
    this.calibrate(event);

    doc.addEventListener('pointermove', this.#onPointerMove);
    doc.addEventListener('pointerup', this.#onPointerUp);
    doc.addEventListener('pointercancel', this.#onPointerCancel);
    // En fase de captura: Escape cancela el arrastre y nada más.
    doc.addEventListener('keydown', this.#onKeyDown, true);
    doc.addEventListener('keyup', this.#onKeyUp, true);
    doc.addEventListener('dragstart', this.#onNativeDragStart);
    home.element.addEventListener('lostpointercapture', this.#onLostCapture);
    return true;
  }

  /**
   * Apunta, con un evento del puntero, dónde está la página de su ventana
   * dentro de esta. Hace falta para soltar en una ventana que no es la del
   * arrastre: hay que llamarlo cuando el puntero entra en cada raíz.
   *
   * @param {MouseEvent} event
   */
  calibrate(event) {
    const { view } = event;
    if (!view) return;

    this.#frames.set(view, {
      x: event.screenX - event.clientX - view.screenX,
      y: event.screenY - event.clientY - view.screenY,
      seen: ++this.#seen,
    });
  }

  /** Termina el arrastre en curso, si lo hay, sin cambiar el layout. */
  cancel() {
    this.#end();
  }

  /**
   * Vuelve a calcular el destino. Hay que llamarlo cuando el dock se pinta a
   * mitad de un arrastre: el layout puede haber cambiado, o su tamaño, o las
   * raíces en las que pinta.
   */
  refresh() {
    const session = this.#session;
    if (!session) return;

    // Sin lo que se arrastra, o sin la raíz que tiene el puntero, no sigue.
    if (!this.#exists(session.source) || !this.#surfaces().some(({ element }) => element === session.home.element)) {
      this.#end();
    } else if (session.active) {
      this.#update(session);
    }
  }

  /**
   * Comando con el que `source` iría a `target`, como si se arrastrara
   * hasta allí y se soltara: en el centro de un grupo que intercambia en
   * lugar de apilar es un intercambio, y la última palabra la tiene
   * `canDrop`. Sirve para mover con otro gesto que no sea el puntero.
   *
   * @param {DragSource} source
   * @param {LayoutTarget} [target]
   * @returns {LayoutCommand | undefined} `undefined` si no se puede: el
   *   arrastre está desactivado, `source` no está en el layout, el comando no
   *   vale o `canDrop` dice que no.
   */
  resolve(source, target = {}) {
    if (this.#disposed || !this.#enabled || !this.#exists(source)) return undefined;

    const { state } = this.#host.model;
    const center = target.position === undefined || target.position === 'center';
    const group = center && target.groupId !== undefined ? findGroup(state, target.groupId) : undefined;
    /** @type {LayoutCommand | undefined} */
    let swap;
    if (group && this.#host.getGroupView(group.id)?.swaps) {
      // Un panel nuevo no tiene con qué intercambiarse.
      if ('panel' in source) return undefined;
      swap = swapFor(source, group);
    }

    const command = swap ?? commandFor(source, target);
    return this.#apply(source, state, command) ? command : undefined;
  }

  /**
   * Añade quien decide el destino antes que el dock. Se les pregunta en el
   * orden en que se añadieron, y vale el primero que proponga uno.
   *
   * Con `outside`, solo se le pregunta cuando el puntero está fuera de todas
   * las ventanas en las que pinta el dock, que es donde a los demás no se les
   * pregunta. Lo que proponga no tiene sitio que enseñar.
   *
   * @param {DropResolver} resolver
   * @param {{ outside?: boolean }} [options]
   * @returns {Disposable} Lo retira.
   */
  addResolver(resolver, { outside = false } = {}) {
    const resolvers = outside ? this.#outside : this.#resolvers;
    resolvers.add(resolver);
    return toDisposable(() => resolvers.delete(resolver));
  }

  /** Cancela el arrastre en curso. Después no empieza ninguno más. */
  dispose() {
    this.#disposed = true;
    this.#end();
  }

  /**
   * Raíces en las que pinta el dock. Las de las ventanas van antes: en el
   * mismo documento, quedan por encima de la suya.
   *
   * @returns {DragSurface[]}
   */
  #surfaces() {
    return [...(this.#host.getSurfaces?.() ?? []), this.#main];
  }

  /** @param {DragSource} source */
  #exists(source) {
    if (typeof source !== 'object' || source === null) return false;

    const { state } = this.#host.model;
    if ('panelId' in source) return findPanel(state, source.panelId) !== undefined;
    if ('groupId' in source) return findGroup(state, source.groupId) !== undefined;
    return 'panel' in source;
  }

  /**
   * Texto de la etiqueta que acompaña al puntero.
   *
   * @param {DragSource} source
   */
  #titleOf(source) {
    const { state } = this.#host.model;
    if ('panel' in source) return source.panel.title ?? source.panel.id ?? '';
    if ('panelId' in source) return findPanel(state, source.panelId)?.panel.title ?? source.panelId;

    const group = findGroup(state, source.groupId);
    const active = group?.panels.find((panel) => panel.id === group.activePanelId);
    const rest = (group?.panels.length ?? 1) - 1;
    return `${active?.title ?? active?.id ?? ''}${rest > 0 ? ` +${rest}` : ''}`;
  }

  /**
   * La pulsación pasa a ser un arrastre.
   *
   * @param {Session} session
   * @returns {boolean} `false` si no se ha podido capturar el puntero.
   */
  #begin(session) {
    const { element } = session.home;
    try {
      // Con el puntero capturado, sus eventos siguen llegando aunque pase por
      // encima de un iframe o salga de la ventana.
      element.setPointerCapture(session.pointerId);
    } catch {
      // El puntero ya no está pulsado.
      this.#end();
      return false;
    }

    session.active = true;
    element.classList.add('dock-dragging');

    const { ownerDocument } = element;
    this.#overlay = ownerDocument.createElement('div');
    this.#overlay.className = 'dock-drop-overlay';
    this.#overlay.hidden = true;
    this.#ghost = ownerDocument.createElement('div');
    this.#ghost.className = 'dock-drag-ghost';
    this.#ghost.textContent = this.#titleOf(session.source);
    element.append(this.#overlay, this.#ghost);
    this.#host.onStart?.(session.source);
    // Quien lo oye puede haberlo cancelado.
    return this.#session === session;
  }

  /**
   * Posición del puntero en la ventana de `doc`, y si está dentro de su
   * página.
   *
   * @param {Session} session
   * @param {Document} doc
   */
  #pointIn(session, doc) {
    const view = doc.defaultView;
    let { x, y } = session;
    if (doc !== session.doc && view) {
      // Los eventos llegan con las coordenadas de la ventana en la que se
      // pulsó: las de esta salen de la pantalla. Si el puntero aún no ha
      // pasado por ella, se supone que sus bordes miden lo mismo y que lo
      // demás (título, barra de direcciones) está arriba.
      const frame = this.#frames.get(view);
      const border = (view.outerWidth - view.innerWidth) / 2;
      x = session.screenX - view.screenX - (frame?.x ?? border);
      y = session.screenY - view.screenY - (frame?.y ?? view.outerHeight - view.innerHeight - border);
    }
    // Sin ventana no hay con qué medir: vale la del arrastre.
    const inside = view ? x >= 0 && y >= 0 && x < view.innerWidth && y < view.innerHeight : doc === session.doc;
    return { x, y, inside };
  }

  /**
   * Raíz que hay bajo el puntero.
   *
   * @param {Session} session
   * @returns {Located | null | undefined} `null` si el puntero está en una
   *   de las ventanas en las que pinta el dock, pero no sobre una raíz;
   *   `undefined` si está fuera de todas.
   */
  #locate(session) {
    const surfaces = this.#surfaces();
    // No se sabe qué ventana del navegador tapa a cuál. La del arrastre es la
    // última que se ha pulsado, así que va delante; después, la última en la
    // que se vio el puntero.
    /** @param {Document} doc */
    const seenIn = (doc) => this.#frames.get(/** @type {Window} */ (doc.defaultView))?.seen ?? 0;
    const others = [...new Set(surfaces.map(({ element }) => element.ownerDocument))]
      .filter((doc) => doc !== session.doc)
      .sort((a, b) => seenIn(b) - seenIn(a));

    for (const doc of [session.doc, ...others]) {
      const point = this.#pointIn(session, doc);
      if (!point.inside) continue;

      for (const surface of surfaces) {
        const { element } = surface;
        const render = element.ownerDocument === doc ? surface.getRender() : null;
        if (!render) continue;

        const { left, top } = cornerOf(element);
        const x = point.x - left;
        const y = point.y - top;
        if (x >= 0 && y >= 0 && x < render.width && y < render.height) return { surface, x, y, left, top };
      }
      return null;
    }
    return undefined;
  }

  /**
   * Lleva la etiqueta al puntero y enseña el destino que le toca.
   *
   * @param {Session} session
   */
  #update(session) {
    const at = this.#locate(session);

    const ghost = this.#ghost;
    if (ghost) {
      // La etiqueta va en la raíz que hay bajo el puntero. Sin ninguna, se
      // queda en la del arrastre, que la recorta si se sale.
      let place = at;
      if (!place) {
        const { left, top } = cornerOf(session.home.element);
        place = { surface: session.home, x: session.x - left, y: session.y - top, left, top };
      }
      const { element } = place.surface;
      if (ghost.parentElement !== element) element.appendChild(ghost);
      ghost.style.transform = `translate(${place.x}px, ${place.y}px)`;
    }

    const drop = this.#resolve(session, at);
    if (drop === session.drop) return;
    session.drop = drop;

    const overlay = this.#overlay;
    if (!overlay) return;
    const rect = drop?.rect;
    overlay.hidden = !rect;
    if (!drop || !rect) return;

    const { element } = drop.surface;
    if (overlay.parentElement !== element) element.appendChild(overlay);
    overlay.classList.toggle('dock-drop-overlay-insert', drop.insert);
    overlay.classList.toggle('dock-drop-overlay-free', drop.free === true);
    overlay.style.left = `${rect.x}px`;
    overlay.style.top = `${rect.y}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
  }

  /**
   * Pregunta a quienes deciden antes que el dock.
   *
   * @param {Session} session
   * @param {Set<DropResolver>} resolvers
   * @param {DropQuery} query
   * @param {GridRender} render Lo pintado en la raíz que hay bajo el puntero
   *   o, fuera de todas, en el dock.
   * @param {DragSurface | null} over Esa raíz; `null` fuera de todas.
   * @returns {Drop | null | undefined} `undefined` si ninguno propone nada.
   */
  #propose(session, resolvers, query, render, over) {
    const { source, memo } = session;
    for (const resolver of resolvers) {
      const proposal = resolver(query);
      if (!proposal) continue;

      // Con el mismo destino que la última vez no se vuelve a preguntar si
      // se puede soltar. El sitio sí se calcula otra vez: puede seguir al
      // puntero.
      const key = `${over ? '!' : '^'}${proposal.key}`;
      const known = memo !== null && memo.key === key && memo.render === render;
      const drop =
        known && !memo.drop
          ? null
          : this.#dropFor(source, query.state, commandFor(source, proposal.target), null, over, !known);
      if (drop) drop.free = true;
      session.memo = { key, render, drop };
      return drop;
    }
    return undefined;
  }

  /**
   * Destino que corresponde a donde está el puntero.
   *
   * @param {Session} session
   * @param {Located | null | undefined} at Raíz que tiene debajo.
   * @returns {Drop | null} `null` si ahí no se puede soltar.
   */
  #resolve(session, at) {
    if (at === null) return null;

    const { source, memo, shiftKey, screenX, screenY } = session;
    if (!at) {
      // Fuera de todas las ventanas solo cabe lo que proponga alguien: por
      // ejemplo, una ventana nueva ahí mismo.
      const main = this.#host.getRender();
      if (!main) return null;

      const corner = cornerOf(this.#host.element);
      const point = this.#pointIn(session, this.#host.element.ownerDocument);
      const query = {
        source,
        state: main.state,
        x: point.x - corner.left,
        y: point.y - corner.top,
        screenX,
        screenY,
        shiftKey,
      };
      return this.#propose(session, this.#outside, query, main, null) ?? null;
    }

    const { surface, x, y, left, top } = at;
    const over = surface.getRender();
    if (!over) return null;

    const { state } = over;
    const hosted = surface.windowId;
    /** @type {DropQuery} */
    const query = { source, state, x, y, screenX, screenY, shiftKey };
    if (hosted !== undefined) query.windowId = hosted;
    const proposed = this.#propose(session, this.#resolvers, query, over, surface);
    if (proposed !== undefined) return proposed;

    // En el dock, se suelta en la ventana de más arriba que haya bajo el
    // puntero y, si no hay ninguna, en el layout principal. La ventana que
    // solo tiene lo que se arrastra no cuenta: se suelta en lo que hay debajo
    // de ella. Y si es la de una raíz de fuera, no hay nada debajo.
    if (hosted !== undefined && holdsOnly(findWindow(state, hosted)?.root, source)) return null;
    const area =
      hosted === undefined
        ? this.#host
            .getWindows?.()
            .find(
              ({ windowId, rect }) => contains(rect, x, y) && !holdsOnly(findWindow(state, windowId)?.root, source),
            )
        : undefined;
    const windowId = hosted ?? area?.windowId;
    const render = area?.render ?? over;
    const { layout, width, height } = render;
    // El puntero, en las coordenadas de esa ventana.
    const ax = x - (area?.rect.x ?? 0);
    const ay = y - (area?.rect.y ?? 0);

    // Sin destino, un panel nuevo va al layout vacío.
    /** @type {LayoutTarget} */
    let target = {};
    /** Marca entre dos pestañas, si se suelta en una cabecera. @type {Rect | null} */
    let mark = null;
    /** Intercambio, si se suelta en el centro de un grupo sin cabecera. @type {LayoutCommand | undefined} */
    let swap;

    if (layout) {
      const groupId = groupAt(layout, ax, ay);
      const group = groupId === undefined ? undefined : findGroup(state, groupId);
      const view = group && this.#host.getGroupView(group.id);
      const rect = group && layout.groups.get(group.id);
      if (!group || !view || !rect) return null;

      const header = view.hasHeader ? view.insets.top : 0;
      const overHeader = ay < rect.y + header;
      const edge = overHeader ? undefined : edgeAt(width, height, ax, ay, ROOT_EDGE);
      if (overHeader && !view.swaps) {
        // Sobre la cabecera: entra en el grupo, entre las pestañas si las hay.
        target = { groupId: group.id, position: 'center' };

        const { tabs } = view;
        if (tabs.length > 0) {
          const boxes = tabs.map((tab) => tab.getBoundingClientRect());
          const slot = slotAt(
            boxes.map((box) => ({ start: box.left - left, end: box.right - left })),
            x,
          );
          // La pestaña que queda justo después del hueco o, en el último, la de antes.
          const before = slot < tabs.length;
          const neighbor = before ? slot : slot - 1;
          const found = group.panels.findIndex((panel) => panel.id === tabs[neighbor].dataset.panelId);
          target.index = found < 0 ? slot : found + (before ? 0 : 1);

          const box = boxes[neighbor];
          mark = { x: (before ? box.left : box.right) - left - 1, y: box.top - top, width: 2, height: box.height };
        }
      } else if (edge) {
        target = windowId === undefined ? { position: edge } : { windowId, position: edge };
      } else {
        // Un grupo que intercambia no apila, porque no deja elegir entre
        // varios paneles: en su centro, y sobre su cabecera si la tiene, lo
        // que se arrastra cambia de sitio con lo que el grupo tiene. Un
        // panel nuevo no tiene con qué, y solo cabe a sus lados.
        const center = !view.swaps || !('panel' in source);
        const content = overHeader
          ? rect
          : { x: rect.x, y: rect.y + header, width: rect.width, height: rect.height - header };
        const position = overHeader && center ? 'center' : zoneAt(content, ax, ay, center);
        target = { groupId: group.id, position };
        if (position === 'center' && view.swaps) swap = swapFor(source, group);
      }

      if (target.position === 'center' && 'panelId' in source) {
        const from = group.panels.findIndex((panel) => panel.id === source.panelId);
        if (from >= 0) {
          // Dentro de su propio grupo, el índice cuenta sin el panel que se
          // mueve. Y si no se suelta entre pestañas, se queda donde está.
          const { index } = target;
          target.index = index === undefined ? from : index > from ? index - 1 : index;
        }
      }
    } else if (hosted !== undefined || state.root) {
      // Aún no tiene tamaño.
      return null;
    } else if (state.windows.length > 0) {
      // El layout principal está vacío, pero hay ventanas: sin un borde, lo
      // que se suelta iría al grupo que tiene el foco, que está en una.
      target = { position: 'left' };
    }

    // La marca cuenta: dos huecos entre pestañas pueden dar el mismo índice.
    const key = `${windowId ?? ''}:${target.groupId ?? ''}:${target.position ?? ''}:${target.index ?? ''}:${mark?.x ?? ''}`;
    if (memo && memo.key === key && memo.render === render) return memo.drop;

    const drop = this.#dropFor(source, state, swap ?? commandFor(source, target), mark, surface);
    session.memo = { key, render, drop };
    return drop;
  }

  /**
   * Lo que supone soltar con ese comando, si se puede.
   *
   * @param {DragSource} source
   * @param {LayoutState} state
   * @param {LayoutCommand} command
   * @param {Rect | null} mark Marca entre dos pestañas, si la hay.
   * @param {DragSurface | null} over Raíz que hay bajo el puntero; `null` si
   *   está fuera de todas.
   * @param {boolean} [ask] Con `false` no se consulta `canDrop`: ya dijo que
   *   sí a ese destino.
   * @returns {Drop | null}
   */
  #dropFor(source, state, command, mark, over, ask = true) {
    const next = this.#apply(source, state, command, ask);
    if (!next) return null;
    // Fuera de todas las ventanas no hay dónde enseñar el sitio.
    if (!over) return { command, rect: null, surface: this.#main, insert: false };
    if (mark) return { command, rect: mark, surface: over, insert: true };

    // El grupo en el que cae lo que se arrastra es el que recibe el foco.
    const id = next.activeGroupId;
    if (id === null) return null;

    const owner = getWindowOf(next, id);
    // La ventana popout que deja de serlo vuelve al dock: quien la pinta
    // fuera la suelta, y su sitio es el que tendrá flotando.
    const back = owner !== undefined && !owner.popout && findWindow(state, owner.id)?.popout === true;
    const rect = this.#host.rectOf?.(next, id, back) ?? this.#host.layoutOf(next)?.groups.get(id);
    if (!rect) return null;

    // El sitio se enseña en la raíz en la que se pinta ese grupo.
    const hosted = back ? undefined : this.#surfaces().find(({ windowId }) => windowId === owner?.id);
    return { command, rect, surface: hosted ?? this.#main, insert: false };
  }

  /**
   * Estado que dejaría ese comando, si vale y se puede soltar con él.
   *
   * @param {DragSource} source
   * @param {LayoutState} state
   * @param {LayoutCommand} command
   * @param {boolean} [ask] Con `false` no se consulta `canDrop`.
   * @returns {LayoutState | null}
   */
  #apply(source, state, command, ask = true) {
    /** @type {LayoutState} */
    let next;
    try {
      next = applyCommand(state, command);
    } catch {
      // Por ejemplo, un panel nuevo con un id que ya está en el layout.
      return null;
    }
    return ask && this.#host.canDrop && !this.#host.canDrop({ source, command }) ? null : next;
  }

  /**
   * Recoge el arrastre: suelta el puntero y quita del DOM lo que se enseñaba.
   *
   * @param {LayoutCommand} [command] Comando que se despacha al soltar. Sin
   *   él, el arrastre se cancela.
   */
  #end(command) {
    const session = this.#session;
    if (!session) return;
    this.#session = null;

    const { doc } = session;
    const { element } = session.home;
    doc.removeEventListener('pointermove', this.#onPointerMove);
    doc.removeEventListener('pointerup', this.#onPointerUp);
    doc.removeEventListener('pointercancel', this.#onPointerCancel);
    doc.removeEventListener('keydown', this.#onKeyDown, true);
    doc.removeEventListener('keyup', this.#onKeyUp, true);
    doc.removeEventListener('dragstart', this.#onNativeDragStart);
    element.removeEventListener('lostpointercapture', this.#onLostCapture);
    if (!session.active) return;

    element.classList.remove('dock-dragging');
    if (element.hasPointerCapture(session.pointerId)) element.releasePointerCapture(session.pointerId);
    this.#overlay?.remove();
    this.#overlay = null;
    this.#ghost?.remove();
    this.#ghost = null;

    // Con todo recogido: el comando vuelve a pintar el dock.
    try {
      if (command) this.#host.model.dispatch(command);
    } finally {
      this.#host.onEnd?.(session.source, command);
    }
  }

  /**
   * Apunta dónde está el puntero.
   *
   * @param {Session} session
   * @param {PointerEvent} event
   */
  #track(session, event) {
    session.x = event.clientX;
    session.y = event.clientY;
    session.screenX = event.screenX;
    session.screenY = event.screenY;
    session.shiftKey = event.shiftKey;
    this.calibrate(event);
  }

  /** @param {PointerEvent} event */
  #onPointerMove = (event) => {
    const session = this.#session;
    if (!session || event.pointerId !== session.pointerId) return;

    // El botón se soltó donde sus eventos no llegan, por ejemplo dentro de un
    // iframe antes de que la pulsación pasara a ser un arrastre.
    if (event.buttons === 0) {
      this.#end();
      return;
    }

    this.#track(session, event);
    if (!session.active) {
      const distance = Math.hypot(session.x - session.originX, session.y - session.originY);
      if (distance < DRAG_THRESHOLD || !this.#begin(session)) return;
    }
    this.#update(session);
  };

  /** @param {PointerEvent} event */
  #onPointerUp = (event) => {
    const session = this.#session;
    if (!session || event.pointerId !== session.pointerId) return;

    /** @type {LayoutCommand | undefined} */
    let command;
    if (session.active) {
      this.#track(session, event);
      this.#update(session);
      command = session.drop?.command;
    }

    this.#end(command);
  };

  /** @param {PointerEvent} event */
  #onPointerCancel = (event) => {
    if (event.pointerId === this.#session?.pointerId) this.#end();
  };

  /** @param {PointerEvent} event */
  #onLostCapture = (event) => {
    const session = this.#session;
    // El evento sube desde cualquier elemento de la raíz que pierda la
    // captura; solo cuenta la de la propia raíz.
    if (session?.active && event.pointerId === session.pointerId && event.target === session.home.element) this.#end();
  };

  /**
   * Si se pulsa sobre una imagen o un texto seleccionado, el navegador empieza
   * su propio arrastre y cancela el puntero. Este arrastre tiene preferencia.
   *
   * @param {Event} event
   */
  #onNativeDragStart = (event) => {
    event.preventDefault();
  };

  /** @param {KeyboardEvent} event */
  #onKeyDown = (event) => {
    if (event.key !== 'Escape' || !this.#session?.active) {
      this.#onKeyUp(event);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.#end();
  };

  /**
   * Pulsar o soltar Mayús a mitad del arrastre puede cambiar el destino sin
   * que el puntero se mueva.
   *
   * @param {KeyboardEvent} event
   */
  #onKeyUp = (event) => {
    const session = this.#session;
    if (!session || session.shiftKey === event.shiftKey) return;

    session.shiftKey = event.shiftKey;
    if (session.active) this.#update(session);
  };
}
