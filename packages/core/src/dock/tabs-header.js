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
 * @param {HeaderContext} context
 * @returns {HeaderRenderer}
 */
export function createTabsHeader({ group, dock }) {
  const { model } = dock;
  const ownerDocument = dock.element.ownerDocument;
  const closeLabel = dock.labels.close;

  const element = ownerDocument.createElement('div');
  element.className = 'dock-tabs';
  element.setAttribute('role', 'tablist');

  /** Id de panel → su pestaña. @type {Map<string, Tab>} */
  const tabs = new Map();

  /** @param {string} panelId */
  const createTab = (panelId) => {
    const tab = ownerDocument.createElement('div');
    tab.className = 'dock-tab';
    tab.setAttribute('role', 'tab');
    tab.tabIndex = 0;
    tab.dataset.panelId = panelId;

    const title = ownerDocument.createElement('span');
    title.className = 'dock-tab-title';

    const close = ownerDocument.createElement('button');
    close.type = 'button';
    close.className = 'dock-tab-close';
    close.title = closeLabel;
    close.textContent = '×';

    tab.append(title, close);
    return { element: tab, title, close };
  };

  /** @param {GroupNode} current */
  const update = (current) => {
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
        tab.close.setAttribute('aria-label', `${closeLabel} ${title}`);
      }
      const active = panel.id === current.activePanelId;
      tab.element.classList.toggle('dock-tab-active', active);
      tab.element.setAttribute('aria-selected', String(active));

      // Solo se mueve la pestaña que no está ya en su sitio.
      if (expected !== tab.element) element.insertBefore(tab.element, expected);
      expected = tab.element.nextSibling;
    }

    for (const [id, tab] of tabs) {
      if (current.panels.some((panel) => panel.id === id)) continue;
      tabs.delete(id);
      tab.element.remove();
    }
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

  element.addEventListener('keydown', (event) => {
    const panelId = panelOf(event);
    // Solo sobre la pestaña: el botón de cerrar ya responde al teclado.
    if (panelId === undefined || event.target !== closest(event, '.dock-tab')) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;

    event.preventDefault();
    model.dispatch({ type: 'setActivePanel', panelId });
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
  return { element, update };
}
