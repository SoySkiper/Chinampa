import { afterEach, describe, expect, it } from 'vitest';
import { LayoutModel } from '../model/layout-model.js';
import { findGroup } from '../model/layout.js';
import { sketch } from '../model/testing.js';
import { createTabsHeader } from './tabs-header.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('./dock.js').Dock} Dock */

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * Cabecera del grupo `g`, con los paneles `a` (Mapa), `b` (sin título) y `c`
 * (Detalle), conectada a su modelo como lo hace el dock.
 *
 * @param {Object} [options]
 * @param {string} [options.close] Texto del botón de cerrar.
 * @param {Document} [options.ownerDocument]
 */
function setup({ close = 'Cerrar', ownerDocument = document } = {}) {
  const model = new LayoutModel({
    layout: {
      version: 1,
      root: {
        type: 'branch',
        orientation: 'horizontal',
        children: [
          {
            type: 'group',
            id: 'g',
            panels: [{ id: 'a', title: 'Mapa' }, { id: 'b' }, { id: 'c', title: 'Detalle' }],
          },
          { type: 'group', id: 'otro', panels: [{ id: 'z' }] },
        ],
      },
      activeGroupId: 'otro',
    },
  });

  const root = ownerDocument.createElement('div');
  ownerDocument.body.appendChild(root);
  const dock = /** @type {Dock} */ (/** @type {unknown} */ ({ element: root, model, labels: { close } }));

  const header = createTabsHeader({ group: groupOf(model), dock });
  root.appendChild(header.element);
  model.onDidChange(({ state }) => {
    const group = findGroup(state, 'g');
    if (group) header.update?.(group);
  });

  return { model, header, element: header.element };
}

/**
 * @param {LayoutModel} model
 * @returns {GroupNode}
 */
function groupOf(model) {
  const group = findGroup(model.state, 'g');
  if (!group) throw new Error('No existe el grupo "g"');
  return group;
}

/** @param {HTMLElement} element */
const tabIds = (element) => [...element.children].map((tab) => tab.getAttribute('data-panel-id'));

/**
 * @param {HTMLElement} element
 * @param {string} panelId
 */
function tab(element, panelId) {
  const found = element.querySelector(`.dock-tab[data-panel-id="${panelId}"]`);
  if (!(found instanceof HTMLElement)) throw new Error(`No hay pestaña para el panel "${panelId}"`);
  return found;
}

/**
 * @param {HTMLElement} element
 * @param {string} panelId
 */
function closeButton(element, panelId) {
  const found = tab(element, panelId).querySelector('.dock-tab-close');
  if (!(found instanceof HTMLElement)) throw new Error(`La pestaña de "${panelId}" no tiene botón de cerrar`);
  return found;
}

/**
 * @param {HTMLElement} target
 * @param {number} [button]
 */
function press(target, button = 0) {
  target.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, button, bubbles: true, cancelable: true }));
}

/**
 * @param {HTMLElement} target
 * @param {string} key
 */
function key(target, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('createTabsHeader', () => {
  describe('pintado', () => {
    it('pinta una pestaña por panel, en el orden del grupo', () => {
      const { element } = setup();

      expect(element.className).toBe('dock-tabs');
      expect(element.getAttribute('role')).toBe('tablist');
      expect(tabIds(element)).toEqual(['a', 'b', 'c']);
    });

    it('el texto de la pestaña es el título del panel o, si no tiene, su id', () => {
      const { element } = setup();

      expect(tab(element, 'a').querySelector('.dock-tab-title')?.textContent).toBe('Mapa');
      expect(tab(element, 'b').querySelector('.dock-tab-title')?.textContent).toBe('b');
    });

    it('el título entero queda como ayuda, por si en la pestaña no cabe', () => {
      const { model, element } = setup();
      const title = /** @type {HTMLElement} */ (tab(element, 'a').querySelector('.dock-tab-title'));
      expect(title.title).toBe('Mapa');

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano de la planta baja' } });

      expect(title.title).toBe('Plano de la planta baja');
    });

    it('marca la pestaña del panel a la vista', () => {
      const { element } = setup();

      expect(tab(element, 'a').classList.contains('dock-tab-active')).toBe(true);
      expect(tab(element, 'a').getAttribute('aria-selected')).toBe('true');
      expect(tab(element, 'b').classList.contains('dock-tab-active')).toBe(false);
      expect(tab(element, 'b').getAttribute('aria-selected')).toBe('false');
    });

    it('cada pestaña se puede alcanzar con el teclado', () => {
      const { element } = setup();

      expect(tab(element, 'a').getAttribute('role')).toBe('tab');
      expect(tab(element, 'a').tabIndex).toBe(0);
    });

    it('el botón de cerrar dice qué panel cierra', () => {
      const { element } = setup();
      const button = closeButton(element, 'a');

      expect(button.getAttribute('type')).toBe('button');
      expect(button.title).toBe('Cerrar');
      expect(button.getAttribute('aria-label')).toBe('Cerrar Mapa');
    });

    it('usa el texto de `labels.close` del dock', () => {
      const { element } = setup({ close: 'Close' });

      expect(closeButton(element, 'b').title).toBe('Close');
      expect(closeButton(element, 'b').getAttribute('aria-label')).toBe('Close b');
    });

    it('crea las pestañas en el documento del dock, no en el global', () => {
      const otherDocument = document.implementation.createHTMLDocument('popout');

      const { element } = setup({ ownerDocument: otherDocument });

      expect(element.ownerDocument).toBe(otherDocument);
      expect(tab(element, 'a').ownerDocument).toBe(otherDocument);
    });
  });

  describe('update', () => {
    it('añade la pestaña de un panel nuevo en su sitio', () => {
      const { model, element } = setup();

      model.dispatch({ type: 'addPanel', panel: { id: 'd', title: 'Nuevo' }, target: { groupId: 'g', index: 1 } });

      expect(tabIds(element)).toEqual(['a', 'd', 'b', 'c']);
      expect(tab(element, 'd').classList.contains('dock-tab-active')).toBe(true);
      expect(tab(element, 'a').classList.contains('dock-tab-active')).toBe(false);
    });

    it('quita la pestaña de un panel que ya no está', () => {
      const { model, element } = setup();

      model.dispatch({ type: 'removePanel', panelId: 'b' });

      expect(tabIds(element)).toEqual(['a', 'c']);
    });

    it('reordena las pestañas sin volver a crearlas', () => {
      const { model, element } = setup();
      const before = { a: tab(element, 'a'), b: tab(element, 'b'), c: tab(element, 'c') };

      model.dispatch({ type: 'movePanel', panelId: 'c', target: { groupId: 'g', index: 0 } });

      expect(tabIds(element)).toEqual(['c', 'a', 'b']);
      expect(tab(element, 'a')).toBe(before.a);
      expect(tab(element, 'b')).toBe(before.b);
      expect(tab(element, 'c')).toBe(before.c);
    });

    it('refleja el cambio de título, también en el botón de cerrar', () => {
      const { model, element } = setup();

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano' } });

      expect(tab(element, 'a').querySelector('.dock-tab-title')?.textContent).toBe('Plano');
      expect(closeButton(element, 'a').getAttribute('aria-label')).toBe('Cerrar Plano');
    });

    it('no toca el DOM si el grupo no ha cambiado', async () => {
      const { model, header, element } = setup();
      /** @type {MutationRecord[]} */
      const records = [];
      const observer = new MutationObserver((list) => records.push(...list));
      observer.observe(element, { childList: true, subtree: true, attributes: true, characterData: true });

      header.update?.(groupOf(model));
      await Promise.resolve();
      records.push(...observer.takeRecords());
      observer.disconnect();

      // `classList.toggle` y `setAttribute` con el mismo valor no cuentan como
      // cambio de estructura: lo que importa es que no se mueva ningún nodo.
      expect(records.filter((record) => record.type === 'childList')).toEqual([]);
    });
  });

  describe('interacción', () => {
    it('pulsar una pestaña pone su panel a la vista y da el foco a su grupo', () => {
      const { model, element } = setup();

      press(tab(element, 'c'));

      expect(sketch(model.state)).toBe('H[>(a b c*) (z*)]');
      expect(tab(element, 'c').classList.contains('dock-tab-active')).toBe(true);
    });

    it('pulsar sobre el título también cuenta', () => {
      const { model, element } = setup();

      press(/** @type {HTMLElement} */ (tab(element, 'b').querySelector('.dock-tab-title')));

      expect(groupOf(model).activePanelId).toBe('b');
    });

    it('solo responde al botón principal', () => {
      const { model, element } = setup();

      press(tab(element, 'c'), 2);

      expect(groupOf(model).activePanelId).toBe('a');
    });

    it('pulsar el botón de cerrar no pone el panel a la vista', () => {
      const { model, element } = setup();

      press(closeButton(element, 'c'));

      expect(groupOf(model).activePanelId).toBe('a');
    });

    it('el botón de cerrar quita el panel', () => {
      const { model, element } = setup();

      closeButton(element, 'b').click();

      expect(sketch(model.state)).toBe('H[(a* c) >(z*)]');
      expect(tabIds(element)).toEqual(['a', 'c']);
    });

    it('el botón central del ratón cierra el panel', () => {
      const { model, element } = setup();
      const event = new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true });

      tab(element, 'c').dispatchEvent(event);

      expect(sketch(model.state)).toBe('H[(a* b) >(z*)]');
      // Sin esto, en Linux el botón central pegaría el portapapeles.
      expect(event.defaultPrevented).toBe(true);
    });

    it('el botón derecho no cierra nada', () => {
      const { model, element } = setup();

      tab(element, 'c').dispatchEvent(new MouseEvent('auxclick', { button: 2, bubbles: true, cancelable: true }));

      expect(tabIds(element)).toEqual(['a', 'b', 'c']);
      expect(groupOf(model).panels).toHaveLength(3);
    });

    it.each(['Enter', ' '])('la tecla "%s" sobre una pestaña pone su panel a la vista', (pressed) => {
      const { model, element } = setup();

      const event = key(tab(element, 'b'), pressed);

      expect(groupOf(model).activePanelId).toBe('b');
      // Sin esto, el espacio desplazaría la página.
      expect(event.defaultPrevented).toBe(true);
    });

    it('otras teclas no hacen nada', () => {
      const { model, element } = setup();

      const event = key(tab(element, 'b'), 'a');

      expect(groupOf(model).activePanelId).toBe('a');
      expect(event.defaultPrevented).toBe(false);
    });

    it('Enter sobre el botón de cerrar se deja al propio botón', () => {
      const { model, element } = setup();

      const event = key(closeButton(element, 'b'), 'Enter');

      expect(groupOf(model).activePanelId).toBe('a');
      expect(event.defaultPrevented).toBe(false);
    });

    it('pulsar la tira, fuera de las pestañas, no hace nada', () => {
      const { model, element } = setup();

      press(element);
      element.click();

      expect(sketch(model.state)).toBe('H[(a* b c) >(z*)]');
    });

    it('ignora la pestaña de un panel que ya no está en el layout', () => {
      const { model, element } = setup();
      const stale = tab(element, 'c');
      // El modelo cambia sin que la cabecera se entere: su pestaña sigue ahí.
      model.dispose();
      model.dispatch({ type: 'removePanel', panelId: 'c' });
      const state = model.state;

      // Un comando sobre un panel que no existe lanzaría.
      press(stale);
      closeButton(element, 'c').click();
      stale.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));

      expect(model.state).toBe(state);
    });
  });
});
