import { applyCommand } from '../model/commands.js';
import { findGroup, findPanel } from '../model/layout.js';
import { edgeAt, slotAt, zoneAt } from './drop-zones.js';

/** @typedef {import('../dock/group-view.js').Insets} Insets */
/** @typedef {import('../grid/geometry.js').GridLayout} GridLayout */
/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../model/commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('../model/commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('../model/layout-model.js').LayoutModel} LayoutModel */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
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
 * Lo que el arrastre necesita del dock.
 *
 * @typedef {Object} DragHost
 * @property {HTMLElement} element Elemento raíz del dock.
 * @property {LayoutModel} model
 * @property {() => GridRender | null} getRender Lo último que se ha pintado.
 * @property {(state: LayoutState) => GridLayout | null} layoutOf Geometría que
 *   tendría ese estado con el tamaño actual del dock.
 * @property {(groupId: string) => DragGroupView | undefined} getGroupView
 * @property {(candidate: DropCandidate) => boolean} [canDrop] Con `false`,
 *   ese destino no admite soltar. Se consulta cuando cambia el destino, no
 *   con cada movimiento del puntero.
 */

/**
 * Dónde caería lo que se arrastra si se soltara ahora.
 *
 * @typedef {Object} Drop
 * @property {LayoutCommand} command Comando que se despacha al soltar.
 * @property {Rect} rect Sitio que se enseña, en coordenadas del dock.
 * @property {boolean} insert Si es `true`, `rect` es la marca entre dos
 *   pestañas; si no, el hueco que ocuparía lo que se arrastra.
 */

/**
 * @typedef {Object} Session
 * @property {number} pointerId
 * @property {DragSource} source
 * @property {number} originX Dónde se pulsó, en coordenadas de la ventana.
 * @property {number} originY
 * @property {number} x Última posición del puntero.
 * @property {number} y
 * @property {boolean} active Es `false` mientras el puntero no se ha movido lo
 *   bastante: hasta entonces es una pulsación, no un arrastre.
 * @property {Drop | null} drop
 * @property {{ key: string, render: GridRender, drop: Drop | null } | null} memo
 *   Último destino calculado: mientras el puntero sigue sobre él y el dock
 *   no se vuelve a pintar, vale el mismo resultado, sea un sitio o ninguno.
 */

/** Píxeles que tiene que moverse el puntero para que la pulsación pase a ser un arrastre. */
const DRAG_THRESHOLD = 4;

/** Ancho de la franja, junto a cada borde del dock, que suelta en ese borde del layout entero. */
const ROOT_EDGE = 16;

/**
 * @param {GridLayout} layout
 * @param {number} x
 * @param {number} y
 * @returns {string | undefined} Id del grupo cuyo hueco contiene el punto.
 */
function groupAt(layout, x, y) {
  for (const [id, rect] of layout.groups) {
    if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) return id;
  }
  return undefined;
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
 */
export class DragController {
  /** @type {DragHost} */
  #host;
  /** @type {Session | null} */
  #session = null;
  /** @type {HTMLElement | null} */
  #overlay = null;
  /** @type {HTMLElement | null} */
  #ghost = null;
  #enabled = true;
  #disposed = false;

  /** @param {DragHost} host */
  constructor(host) {
    this.#host = host;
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

    this.#session = {
      pointerId: event.pointerId,
      source,
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
      drop: null,
      memo: null,
    };

    const { element } = this.#host;
    const { ownerDocument } = element;
    ownerDocument.addEventListener('pointermove', this.#onPointerMove);
    ownerDocument.addEventListener('pointerup', this.#onPointerUp);
    ownerDocument.addEventListener('pointercancel', this.#onPointerCancel);
    // En fase de captura: Escape cancela el arrastre y nada más.
    ownerDocument.addEventListener('keydown', this.#onKeyDown, true);
    ownerDocument.addEventListener('dragstart', this.#onNativeDragStart);
    element.addEventListener('lostpointercapture', this.#onLostCapture);
    return true;
  }

  /** Termina el arrastre en curso, si lo hay, sin cambiar el layout. */
  cancel() {
    this.#end();
  }

  /**
   * Vuelve a calcular el destino. Hay que llamarlo cuando el dock se pinta a
   * mitad de un arrastre: el layout puede haber cambiado, o su tamaño.
   */
  refresh() {
    const session = this.#session;
    if (!session) return;

    if (!this.#exists(session.source)) {
      this.#end();
    } else if (session.active) {
      this.#update(session);
    }
  }

  /** Cancela el arrastre en curso. Después no empieza ninguno más. */
  dispose() {
    this.#disposed = true;
    this.#end();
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
    const { element } = this.#host;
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
    return true;
  }

  /**
   * Lleva la etiqueta al puntero y enseña el destino que le toca.
   *
   * @param {Session} session
   */
  #update(session) {
    const { element } = this.#host;
    const bounds = element.getBoundingClientRect();
    // Origen de las coordenadas del layout: la esquina del dock, por dentro
    // de su borde.
    const left = bounds.left + element.clientLeft;
    const top = bounds.top + element.clientTop;
    const x = session.x - left;
    const y = session.y - top;

    if (this.#ghost) this.#ghost.style.transform = `translate(${x}px, ${y}px)`;

    const drop = this.#resolve(session, x, y, left, top);
    if (drop === session.drop) return;
    session.drop = drop;

    const overlay = this.#overlay;
    if (!overlay) return;
    overlay.hidden = !drop;
    if (!drop) return;

    overlay.classList.toggle('dock-drop-overlay-insert', drop.insert);
    overlay.style.left = `${drop.rect.x}px`;
    overlay.style.top = `${drop.rect.y}px`;
    overlay.style.width = `${drop.rect.width}px`;
    overlay.style.height = `${drop.rect.height}px`;
  }

  /**
   * Destino que corresponde a un punto del dock.
   *
   * @param {Session} session
   * @param {number} x Posición del puntero, en coordenadas del dock.
   * @param {number} y
   * @param {number} left Origen de esas coordenadas, en las de la ventana.
   * @param {number} top
   * @returns {Drop | null} `null` si ahí no se puede soltar.
   */
  #resolve(session, x, y, left, top) {
    const { source } = session;
    const render = this.#host.getRender();
    if (!render) return null;

    const { state, layout, width, height } = render;
    if (x < 0 || y < 0 || x >= width || y >= height) return null;

    // Sin destino, un panel nuevo va al layout vacío.
    /** @type {LayoutTarget} */
    let target = {};
    /** Marca entre dos pestañas, si se suelta en una cabecera. @type {Rect | null} */
    let mark = null;
    /** Intercambio, si se suelta en el centro de un grupo sin cabecera. @type {LayoutCommand | undefined} */
    let swap;

    if (layout) {
      const groupId = groupAt(layout, x, y);
      const group = groupId === undefined ? undefined : findGroup(state, groupId);
      const view = group && this.#host.getGroupView(group.id);
      const rect = group && layout.groups.get(group.id);
      if (!group || !view || !rect) return null;

      const header = view.hasHeader ? view.insets.top : 0;
      const overHeader = y < rect.y + header;
      const edge = overHeader ? undefined : edgeAt(width, height, x, y, ROOT_EDGE);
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
        target = { position: edge };
      } else {
        // Un grupo que intercambia no apila, porque no deja elegir entre
        // varios paneles: en su centro, y sobre su cabecera si la tiene, lo
        // que se arrastra cambia de sitio con lo que el grupo tiene. Un
        // panel nuevo no tiene con qué, y solo cabe a sus lados.
        const center = !view.swaps || !('panel' in source);
        const area = overHeader
          ? rect
          : { x: rect.x, y: rect.y + header, width: rect.width, height: rect.height - header };
        const position = overHeader && center ? 'center' : zoneAt(area, x, y, center);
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
    } else if (state.root) {
      // El dock aún no tiene tamaño.
      return null;
    }

    // La marca cuenta: dos huecos entre pestañas pueden dar el mismo índice.
    const key = `${target.groupId ?? ''}:${target.position ?? ''}:${target.index ?? ''}:${mark?.x ?? ''}`;
    const { memo } = session;
    if (memo && memo.key === key && memo.render === render) return memo.drop;

    const drop = this.#dropFor(source, state, swap ?? commandFor(source, target), mark);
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
   * @returns {Drop | null}
   */
  #dropFor(source, state, command, mark) {
    /** @type {LayoutState} */
    let next;
    try {
      next = applyCommand(state, command);
    } catch {
      // Por ejemplo, un panel nuevo con un id que ya está en el layout.
      return null;
    }
    if (this.#host.canDrop && !this.#host.canDrop({ source, command })) return null;

    // El grupo en el que cae lo que se arrastra es el que recibe el foco.
    const landing = next.activeGroupId === null ? undefined : this.#host.layoutOf(next)?.groups.get(next.activeGroupId);
    const rect = mark ?? landing;
    return rect ? { command, rect, insert: mark !== null } : null;
  }

  /** Recoge el arrastre: suelta el puntero y quita del DOM lo que se enseñaba. */
  #end() {
    const session = this.#session;
    if (!session) return;
    this.#session = null;

    const { element } = this.#host;
    const { ownerDocument } = element;
    ownerDocument.removeEventListener('pointermove', this.#onPointerMove);
    ownerDocument.removeEventListener('pointerup', this.#onPointerUp);
    ownerDocument.removeEventListener('pointercancel', this.#onPointerCancel);
    ownerDocument.removeEventListener('keydown', this.#onKeyDown, true);
    ownerDocument.removeEventListener('dragstart', this.#onNativeDragStart);
    element.removeEventListener('lostpointercapture', this.#onLostCapture);
    if (!session.active) return;

    element.classList.remove('dock-dragging');
    if (element.hasPointerCapture(session.pointerId)) element.releasePointerCapture(session.pointerId);
    this.#overlay?.remove();
    this.#overlay = null;
    this.#ghost?.remove();
    this.#ghost = null;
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

    session.x = event.clientX;
    session.y = event.clientY;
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
      session.x = event.clientX;
      session.y = event.clientY;
      this.#update(session);
      command = session.drop?.command;
    }

    // Primero se recoge todo: el comando vuelve a pintar el dock.
    this.#end();
    if (command) this.#host.model.dispatch(command);
  };

  /** @param {PointerEvent} event */
  #onPointerCancel = (event) => {
    if (event.pointerId === this.#session?.pointerId) this.#end();
  };

  /** @param {PointerEvent} event */
  #onLostCapture = (event) => {
    const session = this.#session;
    // El evento sube desde cualquier elemento del dock que pierda la captura;
    // solo cuenta la del propio dock.
    if (session?.active && event.pointerId === session.pointerId && event.target === this.#host.element) this.#end();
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
    if (event.key !== 'Escape' || !this.#session?.active) return;

    event.preventDefault();
    event.stopPropagation();
    this.#end();
  };
}
