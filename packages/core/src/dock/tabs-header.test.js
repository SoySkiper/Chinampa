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
  const dock = /** @type {Dock} */ (
    /** @type {unknown} */ ({
      element: root,
      model,
      labels: { close, tabs: 'Pestañas' },
      contentId: (/** @type {string} */ id) => `contenido-${id}`,
    })
  );

  const actions = ownerDocument.createElement('div');
  const header = createTabsHeader({ group: groupOf(model), dock, actions });
  root.append(header.element, actions);
  model.onDidChange(({ state }) => {
    const group = findGroup(state, 'g');
    if (group) header.update?.(group);
  });

  return { model, header, element: header.element, actions };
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
 * @param {KeyboardEventInit} [init] Por ejemplo, un modificador.
 */
function key(target, key, init = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/** Id del panel de la pestaña que tiene el foco. */
const focused = () => document.activeElement?.getAttribute('data-panel-id');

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

    it('la tira es una sola parada del tabulador: la pestaña del panel a la vista', () => {
      const { model, element } = setup();

      expect(tab(element, 'a').getAttribute('role')).toBe('tab');
      expect(['a', 'b', 'c'].map((id) => tab(element, id).tabIndex)).toEqual([0, -1, -1]);

      model.dispatch({ type: 'setActivePanel', panelId: 'c' });

      expect(['a', 'b', 'c'].map((id) => tab(element, id).tabIndex)).toEqual([-1, -1, 0]);
    });

    it('el nombre de la pestaña es el título del panel, sin el del botón de cerrar', () => {
      const { model, element } = setup();

      expect(tab(element, 'a').getAttribute('aria-label')).toBe('Mapa');
      expect(tab(element, 'b').getAttribute('aria-label')).toBe('b');

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano' } });

      expect(tab(element, 'a').getAttribute('aria-label')).toBe('Plano');
    });

    it('la pestaña a la vista apunta al contenido de su panel; las demás, que aún no lo tienen, no', () => {
      const { model, element } = setup();

      expect(tab(element, 'a').getAttribute('aria-controls')).toBe('contenido-a');
      expect(tab(element, 'b').hasAttribute('aria-controls')).toBe(false);

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      expect(tab(element, 'b').getAttribute('aria-controls')).toBe('contenido-b');
      expect(tab(element, 'a').hasAttribute('aria-controls')).toBe(false);

      model.dispatch({ type: 'addPanel', panel: { id: 'd' }, target: { groupId: 'g' } });

      expect(tab(element, 'd').getAttribute('aria-controls')).toBe('contenido-d');
      expect(tab(element, 'b').hasAttribute('aria-controls')).toBe(false);
    });

    it('el botón de cerrar no es una parada del tabulador: la pestaña dice qué tecla cierra', () => {
      const { element } = setup();

      expect(closeButton(element, 'a').tabIndex).toBe(-1);
      expect(tab(element, 'a').getAttribute('aria-keyshortcuts')).toBe('Delete');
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

describe('createTabsHeader cuando las pestañas no caben', () => {
  /**
   * Hace que la tira mida `width` y que sus pestañas pidan `content`: jsdom
   * no calcula tamaños.
   *
   * @param {HTMLElement} element
   * @param {number} width
   * @param {number} content
   */
  const size = (element, width, content) => {
    Object.defineProperty(element, 'clientWidth', { configurable: true, value: width });
    Object.defineProperty(element, 'scrollWidth', { configurable: true, value: content });
    element.getBoundingClientRect = () => new DOMRect(0, 0, width, 32);
  };

  /** @param {HTMLElement} actions */
  const listOf = (actions) => /** @type {HTMLSelectElement} */ (actions.querySelector('select.dock-tabs-more'));

  it('mientras caben, la lista de pestañas no se ve', () => {
    const { actions } = setup();

    expect(listOf(actions).hidden).toBe(true);
    expect(listOf(actions).getAttribute('aria-label')).toBe('Pestañas');
  });

  it('cuando no caben, la zona de acciones enseña una lista con todas', () => {
    const { header, element, actions } = setup();
    size(element, 100, 300);

    header.resize?.();

    const list = listOf(actions);
    expect(list.hidden).toBe(false);
    expect([...list.options].map((option) => [option.value, option.textContent])).toEqual([
      ['a', 'Mapa'],
      ['b', 'b'],
      ['c', 'Detalle'],
    ]);
    expect(list.value).toBe('a');
  });

  it('elegir una pestaña de la lista pone su panel a la vista', () => {
    const { model, header, element, actions } = setup();
    size(element, 100, 300);
    header.resize?.();

    const list = listOf(actions);
    list.value = 'c';
    list.dispatchEvent(new Event('change', { bubbles: true }));

    expect(sketch(model.state)).toBe('H[>(a b c*) (z*)]');
    expect(list.value).toBe('c');
  });

  it('la lista sigue a los paneles del grupo, y se esconde cuando vuelven a caber', () => {
    const { model, header, element, actions } = setup();
    size(element, 100, 300);
    header.resize?.();

    model.dispatch({ type: 'removePanel', panelId: 'b' });
    expect([...listOf(actions).options].map((option) => option.value)).toEqual(['a', 'c']);

    size(element, 400, 300);
    header.resize?.();
    expect(listOf(actions).hidden).toBe(true);
  });

  it('la tira se desplaza hasta la pestaña del panel que pasa a estar a la vista', () => {
    const { model, element } = setup();
    size(element, 100, 300);
    const tabC = /** @type {HTMLElement} */ (element.querySelector('[data-panel-id="c"]'));
    tabC.getBoundingClientRect = () => new DOMRect(220, 0, 80, 32);

    model.dispatch({ type: 'setActivePanel', panelId: 'c' });
    // Su borde derecho, en 300, queda en el de la tira, en 100.
    expect(element.scrollLeft).toBe(200);

    const tabA = /** @type {HTMLElement} */ (element.querySelector('[data-panel-id="a"]'));
    tabA.getBoundingClientRect = () => new DOMRect(-200, 0, 80, 32);
    model.dispatch({ type: 'setActivePanel', panelId: 'a' });
    expect(element.scrollLeft).toBe(0);
  });

  it('la rueda del ratón desplaza la tira hacia los lados, solo si no caben', () => {
    const { element } = setup();
    const wheel = () => {
      const event = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(wheel()).toBe(false);
    expect(element.scrollLeft).toBe(0);

    size(element, 100, 300);
    expect(wheel()).toBe(true);
    expect(element.scrollLeft).toBe(40);
  });

  it('al retirar la cabecera se lleva su lista', () => {
    const { header, actions } = setup();

    header.dispose?.();

    expect(actions.children).toHaveLength(0);
  });
});

describe('createTabsHeader con el teclado', () => {
  it.each([
    ['ArrowRight', 'a', 'b'],
    ['ArrowLeft', 'b', 'a'],
    ['Home', 'c', 'a'],
    ['End', 'a', 'c'],
  ])('%s lleva el foco de la pestaña "%s" a la "%s"', (pressed, from, to) => {
    const { model, element } = setup();
    tab(element, from).focus();

    const event = key(tab(element, from), pressed);

    expect(focused()).toBe(to);
    // Sin esto, Inicio y Fin desplazarían la página.
    expect(event.defaultPrevented).toBe(true);
    // El foco se mueve, pero el panel a la vista sigue siendo el mismo.
    expect(groupOf(model).activePanelId).toBe('a');
    expect(tab(element, 'a').tabIndex).toBe(0);
  });

  it('de la última pestaña se pasa a la primera, y al revés', () => {
    const { element } = setup();

    key(tab(element, 'c'), 'ArrowRight');
    expect(focused()).toBe('a');

    key(tab(element, 'a'), 'ArrowLeft');
    expect(focused()).toBe('c');
  });

  it('donde se escribe de derecha a izquierda, las flechas van al revés', () => {
    const { element } = setup();
    element.style.setProperty('direction', 'rtl');

    key(tab(element, 'a'), 'ArrowLeft');
    expect(focused()).toBe('b');

    key(tab(element, 'b'), 'ArrowRight');
    expect(focused()).toBe('a');
  });

  it('sigue el orden de las pestañas después de reordenarlas', () => {
    const { model, element } = setup();
    model.dispatch({ type: 'movePanel', panelId: 'c', target: { groupId: 'g', index: 0 } });

    key(tab(element, 'c'), 'ArrowRight');

    expect(focused()).toBe('a');
  });

  it('Enter pone a la vista el panel de la pestaña con el foco, que pasa a ser la parada del tabulador', () => {
    const { model, element } = setup();
    key(tab(element, 'a'), 'ArrowRight');

    key(tab(element, 'b'), 'Enter');

    expect(groupOf(model).activePanelId).toBe('b');
    expect(focused()).toBe('b');
    expect(['a', 'b', 'c'].map((id) => tab(element, id).tabIndex)).toEqual([-1, 0, -1]);
  });

  it('Supr cierra el panel y deja el foco en la pestaña que ocupa su sitio', () => {
    const { model, element } = setup();
    tab(element, 'b').focus();

    const event = key(tab(element, 'b'), 'Delete');

    expect(sketch(model.state)).toBe('H[(a* c) >(z*)]');
    expect(focused()).toBe('c');
    expect(event.defaultPrevented).toBe(true);
  });

  it('Supr en la última pestaña deja el foco en la anterior', () => {
    const { model, element } = setup();
    tab(element, 'c').focus();

    key(tab(element, 'c'), 'Delete');

    expect(sketch(model.state)).toBe('H[(a* b) >(z*)]');
    expect(focused()).toBe('b');
  });

  it.each(['shiftKey', 'ctrlKey', 'altKey', 'metaKey'])('con %s, las teclas no son de la pestaña', (modifier) => {
    const { model, element } = setup();
    tab(element, 'a').focus();

    for (const pressed of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Delete', 'Enter', ' ']) {
      const event = key(tab(element, 'b'), pressed, { [modifier]: true });
      expect(event.defaultPrevented).toBe(false);
    }

    expect(sketch(model.state)).toBe('H[(a* b c) >(z*)]');
    expect(focused()).toBe('a');
  });

  it.each(['ArrowUp', 'ArrowDown', 'Tab', 'Escape'])('la tecla %s se deja al navegador', (pressed) => {
    const { element } = setup();
    tab(element, 'a').focus();

    const event = key(tab(element, 'a'), pressed);

    expect(event.defaultPrevented).toBe(false);
    expect(focused()).toBe('a');
  });

  it('las teclas sobre el botón de cerrar no son de la pestaña', () => {
    const { model, element } = setup();
    const button = closeButton(element, 'a');
    button.focus();

    for (const pressed of ['ArrowRight', 'End', 'Delete']) {
      expect(key(button, pressed).defaultPrevented).toBe(false);
    }

    expect(document.activeElement).toBe(button);
    expect(groupOf(model).panels).toHaveLength(3);
  });

  it('ignora la pestaña de un panel que ya no está en el layout', () => {
    const { model, element } = setup();
    const stale = tab(element, 'c');
    model.dispose();
    model.dispatch({ type: 'removePanel', panelId: 'c' });
    const state = model.state;

    // Un comando sobre un panel que no existe lanzaría.
    expect(key(stale, 'Delete').defaultPrevented).toBe(false);
    expect(key(stale, 'Enter').defaultPrevented).toBe(false);

    expect(model.state).toBe(state);
  });
});
