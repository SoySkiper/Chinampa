import { safely } from '../lifecycle/safely.js';
import { findPanel, getGroups } from '../model/layout.js';

/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../model/layout-model.js').LayoutModel} LayoutModel */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('./dock.js').Dock} Dock */
/** @typedef {import('./group-view.js').Insets} Insets */

/**
 * Lo que recibe el renderer de un panel al crearse.
 *
 * @typedef {Object} PanelContext
 * @property {PanelState} panel Datos del panel en ese momento.
 * @property {Dock} dock Para despachar comandos con `dock.model` o hablar con
 *   otros paneles por `dock.bus`.
 */

/**
 * Contenido de un panel.
 *
 * @typedef {Object} PanelRenderer
 * @property {HTMLElement} element Ocupa todo el hueco del panel. El dock lo
 *   coloca una vez y no vuelve a cambiarlo de padre mientras el panel exista.
 * @property {(panel: PanelState) => void} [update] Se llama cuando cambian el
 *   título o los parámetros del panel.
 * @property {(width: number, height: number) => void} [layout] Se llama
 *   cuando el panel está a la vista y cambia de tamaño.
 * @property {(visible: boolean) => void} [setVisible] Se llama cuando el
 *   panel pasa a estar a la vista y cuando deja de estarlo.
 * @property {() => void} [dispose] Se llama cuando el panel se cierra.
 */

/** @typedef {(context: PanelContext) => PanelRenderer} PanelFactory */

/**
 * Hueco de un grupo. Con `z`, su contenido se apila a ese nivel: es lo que
 * lo pone encima del marco de su ventana.
 *
 * @typedef {Rect & { z?: number }} Slot
 */

/**
 * Lo que hay que pintar: el estado y el hueco de cada grupo que ya tiene
 * sitio. Lo que pinta un grid (`GridRender`) sirve tal cual.
 *
 * @typedef {Object} PanelPaint
 * @property {LayoutState} state
 * @property {{ groups: ReadonlyMap<string, Slot> } | null} layout Es `null`
 *   si ningún grupo tiene sitio todavía.
 */

/**
 * @typedef {Object} PanelLayerOptions
 * @property {LayoutModel} model
 * @property {(panel: PanelState) => PanelRenderer} createRenderer Crea el
 *   contenido de un panel. No puede lanzar.
 * @property {(groupId: string) => Insets} getInsets Márgenes del contenido
 *   dentro del hueco de ese grupo.
 * @property {(panelId: string) => string} getId Id que lleva en el DOM el
 *   envoltorio de ese panel: es al que apunta su pestaña.
 * @property {(error: unknown) => void} onError Recibe los errores de los
 *   renderers.
 */

/**
 * @typedef {Object} Entry
 * @property {PanelState} panel Datos con los que se pintó por última vez.
 * @property {PanelRenderer} renderer
 * @property {HTMLElement} element Envoltorio que coloca el contenido.
 * @property {boolean} visible
 * @property {Rect | null} area Último sitio en el que se colocó.
 * @property {number | undefined} z Nivel al que está apilado, si no es el
 *   del layout principal.
 */

/**
 * Cada cuántos milisegundos se mira en qué panel está el foco mientras la
 * ventana no lo tiene.
 */
const FOCUS_POLL_MS = 150;

/**
 * Capa con el contenido de todos los paneles.
 *
 * Cada panel tiene un envoltorio hijo directo de la capa, que se coloca con
 * coordenadas justo encima de la zona de contenido de su grupo. Al mover un
 * panel a otro grupo solo cambian esas coordenadas: el contenido no cambia
 * de padre en el DOM, así que un iframe o un vídeo no se recargan.
 *
 * El contenido de un panel se crea la primera vez que se ve y se conserva,
 * oculto, mientras no esté a la vista.
 *
 * Para un lector de pantalla, cada envoltorio es el panel de su pestaña
 * (`role="tabpanel"`), con el título del panel como nombre. Se le puede dar
 * el foco, pero no es una parada del tabulador.
 */
export class PanelLayer {
  /**
   * @readonly
   * @type {HTMLElement}
   */
  element;

  /** @type {PanelLayerOptions} */
  #options;
  /** Id de panel → su contenido. @type {Map<string, Entry>} */
  #entries = new Map();
  #disposed = false;
  #rendering = false;
  /** Lo último que se ha pedido pintar y aún no se ha pintado. @type {PanelPaint | null} */
  #pending = null;
  /** La ventana ha perdido el foco y aún no lo ha recuperado. */
  #blurred = false;
  /** Panel en el que estaba el foco la última vez que se miró. @type {string | undefined} */
  #focusedPanelId;
  /** @type {number | undefined} */
  #focusTimer;

  /**
   * @param {HTMLElement} container
   * @param {PanelLayerOptions} options
   */
  constructor(container, options) {
    this.#options = options;

    this.element = container.ownerDocument.createElement('div');
    this.element.className = 'dock-panels';
    container.appendChild(this.element);

    const view = this.element.ownerDocument.defaultView;
    view?.addEventListener('blur', this.#onWindowBlur);
    view?.addEventListener('focus', this.#onWindowFocus);
  }

  /**
   * Coloca el contenido de los paneles según lo que se acaba de pintar.
   *
   * @param {PanelPaint} render
   */
  render(render) {
    if (this.#disposed) return;

    // Un renderer puede despachar un comando mientras se le pinta, y eso pide
    // otro pintado: espera a que termine el que está en curso.
    this.#pending = render;
    if (this.#rendering) return;

    this.#rendering = true;
    try {
      while (this.#pending && !this.#disposed) {
        const next = this.#pending;
        this.#pending = null;
        this.#renderOnce(next);
      }
    } finally {
      this.#rendering = false;
    }
  }

  /** @param {PanelPaint} render */
  #renderOnce({ state, layout }) {
    const { getInsets, onError } = this.#options;
    const groups = getGroups(state);

    // Primero se lee del DOM (los márgenes) y después se escribe, para no
    // forzar un cálculo de layout por cada grupo.
    /** Id de grupo → zona de su contenido. @type {Map<string, Slot>} */
    const areas = new Map();
    for (const group of groups) {
      const rect = layout?.groups.get(group.id);
      if (!rect) continue;

      const insets = getInsets(group.id);
      areas.set(group.id, {
        x: rect.x + insets.left,
        y: rect.y + insets.top,
        width: Math.max(0, rect.width - insets.left - insets.right),
        height: Math.max(0, rect.height - insets.top - insets.bottom),
        z: rect.z,
      });
    }

    const alive = new Set();
    for (const group of groups) {
      const area = areas.get(group.id);

      for (const panel of group.panels) {
        alive.add(panel.id);

        let entry = this.#entries.get(panel.id);
        // Otro componente es otro contenido: el anterior no sirve.
        if (entry && entry.panel.component !== panel.component) {
          this.#remove(entry);
          entry = undefined;
        }

        const renderer = entry?.renderer;
        if (entry && renderer && entry.panel !== panel) {
          entry.panel = panel;
          entry.element.setAttribute('aria-label', panel.title ?? panel.id);
          safely(() => renderer.update?.(panel), onError);
        }

        if (area && panel.id === group.activePanelId) {
          this.#show(entry ?? this.#create(panel), area);
        } else if (entry) {
          this.#hide(entry);
        }
      }
    }

    for (const [id, entry] of this.#entries) {
      if (!alive.has(id)) this.#remove(entry);
    }
  }

  /** Destruye el contenido de todos los paneles y quita la capa del DOM. */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    const view = this.element.ownerDocument.defaultView;
    view?.removeEventListener('blur', this.#onWindowBlur);
    view?.removeEventListener('focus', this.#onWindowFocus);
    this.#stopFocusPolling();
    for (const entry of [...this.#entries.values()]) this.#remove(entry);
    this.element.remove();
  }

  /**
   * @param {PanelState} panel
   * @returns {Entry}
   */
  #create(panel) {
    const element = this.element.ownerDocument.createElement('div');
    element.className = 'dock-panel dock-panel-hidden';
    element.dataset.panelId = panel.id;
    element.id = this.#options.getId(panel.id);
    element.setAttribute('role', 'tabpanel');
    element.setAttribute('aria-label', panel.title ?? panel.id);
    element.tabIndex = -1;

    const renderer = this.#options.createRenderer(panel);
    element.appendChild(renderer.element);

    const activate = () => this.#activate(panel.id);
    // En fase de captura, para enterarse aunque el contenido detenga el evento.
    element.addEventListener('pointerdown', activate, true);
    element.addEventListener('focusin', activate);

    this.element.appendChild(element);
    /** @type {Entry} */
    const entry = { panel, renderer, element, visible: false, area: null, z: undefined };
    this.#entries.set(panel.id, entry);
    return entry;
  }

  /**
   * @param {Entry} entry
   * @param {Slot} area
   */
  #show(entry, area) {
    const { renderer, element } = entry;
    const { onError } = this.#options;
    const previous = entry.area;
    const becameVisible = !entry.visible;

    if (becameVisible) element.classList.remove('dock-panel-hidden');
    if (entry.z !== area.z) {
      entry.z = area.z;
      element.style.zIndex = area.z === undefined ? '' : String(area.z);
    }
    if (!previous || previous.x !== area.x) element.style.left = `${area.x}px`;
    if (!previous || previous.y !== area.y) element.style.top = `${area.y}px`;
    if (!previous || previous.width !== area.width) element.style.width = `${area.width}px`;
    if (!previous || previous.height !== area.height) element.style.height = `${area.height}px`;
    entry.area = area;
    entry.visible = true;

    // El renderer se entera con el contenido ya colocado y a la vista, por si
    // necesita medirlo.
    if (!previous || previous.width !== area.width || previous.height !== area.height) {
      safely(() => renderer.layout?.(area.width, area.height), onError);
    }
    if (becameVisible) safely(() => renderer.setVisible?.(true), onError);
  }

  /** @param {Entry} entry */
  #hide(entry) {
    if (!entry.visible) return;

    entry.visible = false;
    entry.element.classList.add('dock-panel-hidden');
    safely(() => entry.renderer.setVisible?.(false), this.#options.onError);
  }

  /** @param {Entry} entry */
  #remove(entry) {
    this.#entries.delete(entry.panel.id);
    entry.element.remove();
    safely(() => entry.renderer.dispose?.(), this.#options.onError);
  }

  /**
   * Da el foco al grupo en el que está el panel.
   *
   * @param {string} panelId
   */
  #activate(panelId) {
    const { model } = this.#options;
    const location = findPanel(model.state, panelId);
    if (location) model.dispatch({ type: 'setActiveGroup', groupId: location.group.id });
  }

  /**
   * Al pulsar dentro de un iframe, el evento no llega a este documento. Lo
   * que sí se nota es que la ventana pierde el foco y el elemento activo pasa
   * a ser ese iframe.
   *
   * Si después el foco pasa de ese iframe a otro, la ventana ya no avisa de
   * nada: mientras no recupere el foco, se mira cada poco cuál es el elemento
   * activo.
   */
  #onWindowBlur = () => {
    this.#blurred = true;
    const view = this.element.ownerDocument.defaultView;
    // El elemento activo se actualiza justo después del `blur`.
    view?.setTimeout(this.#checkFocus, 0);
    this.#focusTimer ??= view?.setInterval(this.#checkFocus, FOCUS_POLL_MS);
  };

  /** Con el foco de vuelta en este documento, los eventos llegan solos. */
  #onWindowFocus = () => {
    this.#blurred = false;
    this.#focusedPanelId = undefined;
    this.#stopFocusPolling();
  };

  #stopFocusPolling() {
    if (this.#focusTimer === undefined) return;
    this.element.ownerDocument.defaultView?.clearInterval(this.#focusTimer);
    this.#focusTimer = undefined;
  }

  /** Da el foco al grupo del panel que contiene el elemento activo, si ha cambiado. */
  #checkFocus = () => {
    if (this.#disposed || !this.#blurred) return;

    const active = this.element.ownerDocument.activeElement;
    const panel = /** @type {HTMLElement | null | undefined} */ (active?.closest('.dock-panel'));
    const panelId = panel?.parentElement === this.element ? panel.dataset.panelId : undefined;
    if (panelId !== undefined && panelId !== this.#focusedPanelId) this.#activate(panelId);
    this.#focusedPanelId = panelId;
  };
}
