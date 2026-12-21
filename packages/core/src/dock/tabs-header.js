import { findPanel } from '../model/layout.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('./group-view.js').HeaderContext} HeaderContext */
/** @typedef {import('./group-view.js').HeaderRenderer} HeaderRenderer */

/**
 * @typedef {Object} Tab
 * @property {HTMLElement} element
 * @property {HTMLElement} title
 * @property {HTMLElement} close
 */

/**
 * El elemento más cercano al origen del evento que cumple `selector`.
 *
 * No usa `instanceof`: el evento puede venir de otra ventana.
 *
 * @param {Event} event
 * @param {string} selector
 * @returns {HTMLElement | null}
 */
function closest(event, selector) {
  const target = /** @type {Partial<Element> | null} */ (event.target);
  return /** @type {HTMLElement | null} */ (target?.closest?.(selector) ?? null);
}

/**
 * Cabecera con una pestaña por panel. Pulsar una pestaña pone su panel a la
 * vista; su botón, o el botón central del ratón, lo cierra.
 *
 * Con el teclado, la tira es una sola parada del tabulador: la pestaña del
 * panel a la vista. Dentro de ella, las flechas, Inicio y Fin llevan el foco
 * de una pestaña a otra; Enter o espacio ponen su panel a la vista, y Supr lo
 * cierra.
 *
 * Las pestañas que no caben no se recortan: la tira se desplaza, con la rueda
 * del ratón o al llevar el foco a una pestaña, y la del panel a la vista
 * queda siempre visible. Mientras no caben, la zona de acciones de la
 * cabecera enseña una lista con todas, para ir a cualquiera, y a su lado un
 * hueco libre del que coger el grupo.
 *
 * @param {HeaderContext} context
 * @returns {HeaderRenderer}
 */
export function createTabsHeader({ group, dock, actions }) {
  const { model } = dock;
  const ownerDocument = dock.element.ownerDocument;
  const closeLabel = dock.labels.close;

  const element = ownerDocument.createElement('div');
  element.className = 'dock-tabs';
  element.setAttribute('role', 'tablist');

  // Lista con todas las pestañas. Es un `select`: su desplegable lo pinta el
  // navegador, así que no lo recorta ningún grupo y vale con teclado y dedo.
  const more = ownerDocument.createElement('select');
  more.className = 'dock-tabs-more';
  more.hidden = true;
  more.title = dock.labels.tabs;
  more.setAttribute('aria-label', dock.labels.tabs);
  more.addEventListener('change', () => {
    if (findPanel(model.state, more.value)) model.dispatch({ type: 'setActivePanel', panelId: more.value });
  });
  actions?.prepend(more);

  let current = group;
  /** Id del panel cuya pestaña se dejó a la vista la última vez. @type {string | null | undefined} */
  let revealed;

  /** `true` si las pestañas no caben en la tira. */
  const overflows = () => element.scrollWidth > element.clientWidth;

  /**
   * Enseña la lista si las pestañas no caben y, si ha cambiado el panel a la
   * vista o `force` lo pide, desplaza la tira hasta su pestaña.
   *
   * @param {boolean} [force]
   */
  const fit = (force) => {
    const over = overflows();
    more.hidden = !over;
    if (over) {
      more.replaceChildren(
        ...current.panels.map((panel) => {
          const option = ownerDocument.createElement('option');
          option.value = panel.id;
          option.textContent = panel.title ?? panel.id;
          return option;
        }),
      );
      more.value = current.activePanelId ?? '';
    }

    const active = current.activePanelId;
    if (!force && active === revealed) return;
    revealed = active;
    const tab = active === null || active === undefined ? undefined : tabs.get(active)?.element;
    if (!tab || !overflows()) return;

    // Con los rectángulos vale igual donde se escribe de derecha a izquierda.
    const strip = element.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left < strip.left) element.scrollLeft += box.left - strip.left;
    else if (box.right > strip.right) element.scrollLeft += box.right - strip.right;
  };

  // La rueda desplaza la tira hacia los lados.
  element.addEventListener('wheel', (event) => {
    if (event.deltaX !== 0 || event.deltaY === 0 || !overflows()) return;

    element.scrollLeft += event.deltaY;
    event.preventDefault();
  });

  /** Id de panel → su pestaña. @type {Map<string, Tab>} */
  const tabs = new Map();

  /** @param {string} panelId */
  const createTab = (panelId) => {
    const tab = ownerDocument.createElement('div');
    tab.className = 'dock-tab';
    tab.setAttribute('role', 'tab');
    // Lo que cierra la pestaña sin ratón: su botón no es una parada del tabulador.
    tab.setAttribute('aria-keyshortcuts', 'Delete');
    tab.dataset.panelId = panelId;

    const title = ownerDocument.createElement('span');
    title.className = 'dock-tab-title';

    const close = ownerDocument.createElement('button');
    close.type = 'button';
    close.className = 'dock-tab-close';
    close.tabIndex = -1;
    close.title = closeLabel;
    close.textContent = '×';

    tab.append(title, close);
    return { element: tab, title, close };
  };

  /** @param {GroupNode} next */
  const update = (next) => {
    current = next;
    /** Sitio que le toca a la siguiente pestaña. @type {ChildNode | null} */
    let expected = element.firstChild;
    for (const panel of current.panels) {
      let tab = tabs.get(panel.id);
      if (!tab) {
        tab = createTab(panel.id);
        tabs.set(panel.id, tab);
      }

      const title = panel.title ?? panel.id;
      if (tab.title.textContent !== title) {
        tab.title.textContent = title;
        // El título entero, por si en la pestaña no cabe.
        tab.title.title = title;
        // El nombre de la pestaña es su título, sin el del botón que lleva dentro.
        tab.element.setAttribute('aria-label', title);
        tab.close.setAttribute('aria-label', `${closeLabel} ${title}`);
      }
      const active = panel.id === current.activePanelId;
      tab.element.classList.toggle('dock-tab-active', active);
      tab.element.setAttribute('aria-selected', String(active));
      // El contenido vive en otra capa del dock y no se crea hasta que se ve:
      // solo lo señala la pestaña que lo tiene a la vista.
      if (active) tab.element.setAttribute('aria-controls', dock.contentId(panel.id));
      else tab.element.removeAttribute('aria-controls');
      // A las demás se llega con las flechas.
      tab.element.tabIndex = active ? 0 : -1;

      // Solo se mueve la pestaña que no está ya en su sitio.
      if (expected !== tab.element) element.insertBefore(tab.element, expected);
      expected = tab.element.nextSibling;
    }

    for (const [id, tab] of tabs) {
      if (current.panels.some((panel) => panel.id === id)) continue;
      tabs.delete(id);
      tab.element.remove();
    }
    fit();
  };

  /**
   * Id del panel de la pestaña sobre la que ocurre el evento, si sigue en el
   * layout.
   *
   * @param {Event} event
   */
  const panelOf = (event) => {
    const panelId = closest(event, '.dock-tab')?.dataset.panelId;
    return panelId !== undefined && findPanel(model.state, panelId) ? panelId : undefined;
  };

  element.addEventListener('pointerdown', (event) => {
    const panelId = panelOf(event);
    if (panelId === undefined || event.button !== 0 || closest(event, '.dock-tab-close')) return;
    model.dispatch({ type: 'setActivePanel', panelId });
  });

  /**
   * Pestaña del panel a la vista en el grupo que tiene el foco o, si no tiene
   * pestañas, su contenido: si ese grupo se pinta en `root`, una de las raíces
   * del dock. Solo de este dock: un panel puede tener otro dock dentro.
   *
   * @param {Element} root
   */
  const activeIn = (root) => {
    const active = dock.activePanel;
    return (
      [...root.querySelectorAll('.dock-grid-cell-active .dock-tab-active')].find(
        (tab) => tab.closest('.dock-root') === root,
      ) ??
      (active && root.querySelector(`#${dock.contentId(active.id)}`))
    );
  };

  /**
   * Lleva el foco a la pestaña que ocupa el sitio `index` de la tira o, si
   * la cabecera ya no está porque el grupo se ha quedado sin paneles, a la del
   * panel a la vista en el grupo que ha recibido el foco. Si no queda nada
   * que lo reciba, a la raíz del dock: así no vuelve a `body`, y el teclado
   * sigue donde estaba.
   *
   * @param {number} index
   * @param {Element} [root] Raíz en la que se pintaba la tira: la del dock o
   *   la de su ventana popout.
   */
  const focusAt = (index, root = dock.element) => {
    const strip = element.children;
    const next = element.isConnected
      ? strip[Math.min(index, strip.length - 1)]
      : // El grupo se ha ido con su última pestaña: el foco pasa al que queda
        // activo, en la raíz en la que estaba o, si ahí no queda nada, en la
        // del dock.
        (activeIn(root) ?? activeIn(dock.element));
    if (next) {
      /** @type {HTMLElement} */ (next).focus();
    } else if (!element.isConnected) {
      // La raíz no es una parada del tabulador: solo recibe el foco así.
      dock.element.tabIndex = -1;
      dock.element.focus();
    }
  };

  element.addEventListener('keydown', (event) => {
    const tab = closest(event, '.dock-tab');
    const panelId = panelOf(event);
    // Solo sobre la pestaña, y sin modificadores: las combinaciones no son suyas.
    if (!tab || panelId === undefined || event.target !== tab) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const { key } = event;
    const count = element.children.length;
    const index = [...element.children].indexOf(tab);
    if (key === 'Enter' || key === ' ') {
      model.dispatch({ type: 'setActivePanel', panelId });
    } else if (key === 'Delete') {
      // Antes de cerrarla, mientras la tira sigue en su raíz.
      const root = element.closest('.dock-root') ?? undefined;
      model.dispatch({ type: 'removePanel', panelId });
      // El foco no se pierde con la pestaña: pasa a la que ocupa su sitio.
      focusAt(index, root);
    } else if (key === 'Home') {
      focusAt(0);
    } else if (key === 'End') {
      focusAt(count - 1);
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      // Donde se escribe de derecha a izquierda, la tira se ve al revés.
      const rtl = element.ownerDocument.defaultView?.getComputedStyle(element).direction === 'rtl';
      const step = (key === 'ArrowRight') === rtl ? -1 : 1;
      // De la última se pasa a la primera, y al revés.
      focusAt((index + step + count) % count);
    } else {
      return;
    }
    event.preventDefault();
  });

  element.addEventListener('click', (event) => {
    const panelId = panelOf(event);
    if (panelId !== undefined && closest(event, '.dock-tab-close')) model.dispatch({ type: 'removePanel', panelId });
  });

  element.addEventListener('auxclick', (event) => {
    const panelId = panelOf(event);
    if (panelId === undefined || event.button !== 1) return;

    event.preventDefault();
    model.dispatch({ type: 'removePanel', panelId });
  });

  update(group);
  return {
    element,
    update,
    // La tira cambia de ancho con su grupo: lo que cabía puede dejar de caber.
    resize: () => fit(true),
    dispose: () => more.remove(),
  };
}
