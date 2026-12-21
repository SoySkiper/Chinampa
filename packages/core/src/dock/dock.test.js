import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LayoutError } from '../model/layout.js';
import { sketch } from '../model/testing.js';
import { createDock } from './dock.js';

/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('../model/serialize.js').WindowInput} WindowInput */
/** @typedef {import('./dock.js').Dock} Dock */
/** @typedef {import('./dock.js').DockOptions} DockOptions */
/** @typedef {import('./dock.js').PluginContext} PluginContext */
/** @typedef {import('./panel-layer.js').PanelContext} PanelContext */
/** @typedef {ReturnType<typeof createContent>} TestContent */

/** Docks creados en el test en curso. @type {Dock[]} */
const docks = [];

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  for (const dock of docks.splice(0)) dock.dispose();
  vi.restoreAllMocks();
  Reflect.deleteProperty(/** @type {object} */ (document.defaultView), 'ResizeObserver');
  document.body.replaceChildren();
});

function createContainer(doc = document) {
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  return container;
}

/**
 * `H[(mapa* lista) (camara*)]`. En 800 × 600, el grupo `izq` mide 300 de ancho.
 *
 * @returns {LayoutInput}
 */
const twoGroups = () => ({
  version: 1,
  root: {
    type: 'branch',
    id: 'root',
    orientation: 'horizontal',
    children: [
      {
        type: 'group',
        id: 'izq',
        panels: [
          { id: 'mapa', component: 'texto', title: 'Mapa' },
          { id: 'lista', component: 'texto', title: 'Lista' },
        ],
      },
      { type: 'group', id: 'der', panels: [{ id: 'camara', component: 'texto', title: 'Cámara 1' }] },
    ],
    sizes: [300, 500],
  },
});

/** @param {PanelContext} context */
function createContent({ panel }) {
  const element = document.createElement('div');
  element.className = 'contenido';
  element.textContent = panel.id;
  return { element, update: vi.fn(), layout: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
}

/**
 * Dock con el layout de dos grupos y el componente `texto`.
 *
 * @param {DockOptions & { size?: [number, number] | null }} [options] `size`
 *   es el tamaño que se le da; `null` para no dárselo todavía.
 */
function setup({ size = [800, 600], ...options } = {}) {
  /** Id de panel → su contenido. @type {Map<string, TestContent>} */
  const contents = new Map();
  const texto = vi.fn((/** @type {PanelContext} */ context) => {
    const content = createContent(context);
    contents.set(context.panel.id, content);
    return content;
  });
  const onError = vi.fn();

  const container = createContainer();
  const dock = createDock(container, { layout: twoGroups(), onError, ...options, components: { texto, ...options.components } });
  docks.push(dock);
  if (size) dock.layout(size[0], size[1]);

  /** @param {string} id */
  const content = (id) => {
    const found = contents.get(id);
    if (!found) throw new Error(`No se ha creado el contenido del panel "${id}"`);
    return found;
  };
  return { dock, container, texto, onError, content };
}

/**
 * @param {Dock} dock
 * @param {string} selector
 */
function find(dock, selector) {
  const element = dock.element.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`No hay ningún elemento "${selector}"`);
  return element;
}

/**
 * @param {Dock} dock
 * @param {string} groupId
 */
const cell = (dock, groupId) => find(dock, `.dock-grid-cell[data-group-id="${groupId}"]`);

/**
 * @param {Dock} dock
 * @param {string} panelId
 */
const tab = (dock, panelId) => find(dock, `.dock-tab[data-panel-id="${panelId}"]`);

/**
 * @param {Dock} dock
 * @param {string} panelId
 */
const panel = (dock, panelId) => find(dock, `.dock-panel[data-panel-id="${panelId}"]`);

/** Paneles a la vista. @param {Dock} dock */
const visible = (dock) =>
  [...dock.element.querySelectorAll('.dock-panel:not(.dock-panel-hidden)')].map((element) =>
    element.getAttribute('data-panel-id'),
  );

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

/**
 * @param {HTMLElement} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
}

/**
 * jsdom no calcula posiciones. Hace que la zona de contenido de cada grupo
 * quede `height()` píxeles por debajo del borde de su hueco, como si esa fuera
 * la altura de su cabecera.
 *
 * @param {() => number} height
 */
function fakeHeaderHeight(height) {
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(
    /** @this {HTMLElement} */ function () {
      return this.parentElement?.closest('.dock-grid-cell') ?? null;
    },
  );
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
    /** @this {HTMLElement} */ function () {
      return this.classList.contains('dock-group-body') && this.previousElementSibling ? height() : 0;
    },
  );
}

/**
 * Arrastra con el puntero desde `handle` hasta un punto del dock.
 *
 * jsdom no calcula posiciones: el dock queda en la esquina de la ventana, así
 * que las coordenadas de la ventana son las del dock.
 *
 * @param {HTMLElement} handle Elemento sobre el que se pulsa.
 * @param {[number, number]} to
 * @param {{ drop?: boolean }} [options] Con `drop: false` no suelta.
 */
function dragTo(handle, [clientX, clientY], { drop = true } = {}) {
  pointer(handle, 'pointerdown', { clientX: 0, clientY: 0 });
  pointer(document.body, 'pointermove', { clientX, clientY, buttons: 1 });
  if (drop) pointer(document.body, 'pointerup', { clientX, clientY });
}

/** `ResizeObserver` de mentira: las notificaciones se lanzan a mano. */
class FakeResizeObserver {
  /** @type {FakeResizeObserver[]} */
  static instances = [];

  /** @type {Set<Element>} */
  targets = new Set();
  disconnected = false;

  /** @param {ResizeObserverCallback} callback */
  constructor(callback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  /** @param {Element} target */
  observe(target) {
    this.targets.add(target);
  }

  /** @param {Element} target */
  unobserve(target) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
    this.disconnected = true;
  }

  /**
   * Notifica el tamaño de cada elemento: `[elemento, ancho, alto]`.
   *
   * @param {...[Element, number, number]} sizes
   */
  notify(...sizes) {
    const entries = sizes.map(([target, width, height]) => ({ target, contentRect: { width, height } }));
    this.callback(/** @type {any} */ (entries), /** @type {any} */ (this));
  }
}

/** Instala el `ResizeObserver` de mentira y devuelve el que cree el dock. */
function fakeResizeObserver() {
  FakeResizeObserver.instances = [];
  Object.defineProperty(document.defaultView, 'ResizeObserver', { configurable: true, value: FakeResizeObserver });
  return () => {
    const [observer] = FakeResizeObserver.instances;
    if (FakeResizeObserver.instances.length !== 1) throw new Error('El dock no ha creado un único observador');
    return observer;
  };
}

describe('createDock', () => {
  describe('elemento raíz', () => {
    it('monta el elemento raíz dentro del contenedor', () => {
      const container = createContainer();

      const dock = createDock(container);

      expect(dock.element.parentElement).toBe(container);
      expect(dock.element.className).toBe('dock-root');
    });

    it('añade las clases de `className` a la clase base', () => {
      const dock = createDock(createContainer(), { className: 'mi-tema' });

      expect(dock.element.className).toBe('dock-root mi-tema');
    });

    it('crea el elemento en el documento del contenedor, no en el global', () => {
      const otherDocument = document.implementation.createHTMLDocument('popout');

      const dock = createDock(createContainer(otherDocument), { layout: twoGroups() });
      dock.layout(800, 600);

      expect(dock.element.ownerDocument).toBe(otherDocument);
      expect(find(dock, '.dock-tab').ownerDocument).toBe(otherDocument);
      expect(find(dock, '.dock-panel-missing').ownerDocument).toBe(otherDocument);
    });

    it('dentro van el grid y, encima, la capa con el contenido de los paneles', () => {
      const dock = createDock(createContainer());

      expect([...dock.element.children].map((child) => child.className)).toEqual(['dock-grid', 'dock-panels']);
    });
  });

  describe('layout inicial', () => {
    it('sin layout empieza vacío', () => {
      const dock = createDock(createContainer());
      dock.layout(800, 600);

      expect(dock.model.state.root).toBeNull();
      expect(dock.element.querySelectorAll('.dock-grid-cell, .dock-panel')).toHaveLength(0);
    });

    it('pinta el layout que recibe', () => {
      const { dock } = setup();

      expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)]');
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 300, 600]);
      expect(box(cell(dock, 'der'))).toEqual([300, 0, 500, 600]);
    });

    it('cada grupo tiene sus pestañas', () => {
      const { dock } = setup();

      const titles = [...cell(dock, 'izq').querySelectorAll('.dock-tab-title')].map((title) => title.textContent);
      expect(titles).toEqual(['Mapa', 'Lista']);
      expect(tab(dock, 'mapa').classList.contains('dock-tab-active')).toBe(true);
    });

    it('con un layout inválido lanza y no deja nada montado', () => {
      const container = createContainer();

      expect(() => createDock(container, { layout: /** @type {any} */ ({ version: 99 }) })).toThrow(LayoutError);
      expect(container.childElementCount).toBe(0);
    });
  });

  describe('contenido de los paneles', () => {
    it('pinta el panel a la vista de cada grupo con su componente', () => {
      const { dock, content } = setup();

      expect(visible(dock)).toEqual(['mapa', 'camara']);
      expect(panel(dock, 'mapa').firstElementChild).toBe(content('mapa').element);
      expect(box(panel(dock, 'camara'))).toEqual([300, 0, 500, 600]);
    });

    it('el componente recibe el panel y el dock', () => {
      const { dock, texto } = setup();

      expect(texto).toHaveBeenCalledTimes(2);
      expect(texto.mock.calls[0][0].panel).toEqual({ id: 'mapa', component: 'texto', title: 'Mapa' });
      expect(texto.mock.calls[0][0].dock).toBe(dock);
    });

    it('sin tamaño todavía no crea el contenido de ningún panel', () => {
      const { dock, texto } = setup({ size: null });

      expect(dock.element.querySelectorAll('.dock-grid-cell')).toHaveLength(2);
      expect(texto).not.toHaveBeenCalled();
    });

    it('un componente desconocido enseña su nombre en el hueco', () => {
      const { dock, onError } = setup();

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'x', component: 'no-existe' }, target: { groupId: 'der' } });

      const missing = panel(dock, 'x').firstElementChild;
      expect(missing?.className).toBe('dock-panel-missing');
      expect(missing?.textContent).toBe('no-existe');
      expect(onError).not.toHaveBeenCalled();
    });

    it('un panel sin componente deja el hueco vacío', () => {
      const { dock } = setup();

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'x' }, target: { groupId: 'der' } });

      expect(panel(dock, 'x').firstElementChild?.className).toBe('dock-panel-missing');
      expect(panel(dock, 'x').textContent).toBe('');
    });

    it('un nombre heredado de Object no cuenta como componente', () => {
      const { dock, onError } = setup();

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'x', component: 'toString' }, target: { groupId: 'der' } });

      expect(panel(dock, 'x').textContent).toBe('toString');
      expect(onError).not.toHaveBeenCalled();
    });

    it('si un componente falla al crearse, avisa a `onError` y el resto se pinta', () => {
      const error = new Error('boom');
      const { dock, onError } = setup({
        components: {
          roto: () => {
            throw error;
          },
        },
      });

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'x', component: 'roto' }, target: { groupId: 'der' } });

      expect(onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(panel(dock, 'x').textContent).toBe('roto');
      expect(visible(dock)).toEqual(['mapa', 'x']);
    });

    it('si un componente no devuelve `element`, avisa a `onError` y el resto se pinta', () => {
      const { dock, onError } = setup({ components: { vacio: () => /** @type {any} */ ({}) } });

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'x', component: 'vacio' }, target: { groupId: 'der' } });

      expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError));
      expect(panel(dock, 'x').textContent).toBe('vacio');
      expect(visible(dock)).toEqual(['mapa', 'x']);
    });
  });

  describe('interacción', () => {
    it('pulsar una pestaña enseña su panel', () => {
      const { dock, content } = setup();

      pointer(tab(dock, 'lista'), 'pointerdown');

      expect(visible(dock)).toEqual(['camara', 'lista']);
      expect(content('mapa').setVisible).toHaveBeenLastCalledWith(false);
      expect(content('mapa').element.isConnected).toBe(true);
    });

    it('pulsar una pestaña de otro grupo le da el foco', () => {
      const { dock } = setup();

      pointer(tab(dock, 'camara'), 'pointerdown');

      expect(dock.model.state.activeGroupId).toBe('der');
      expect(cell(dock, 'der').classList.contains('dock-grid-cell-active')).toBe(true);
    });

    it('pulsar dentro de un panel da el foco a su grupo', () => {
      const { dock, content } = setup();

      pointer(content('camara').element, 'pointerdown');

      expect(dock.model.state.activeGroupId).toBe('der');
    });

    it('el botón de cerrar quita el panel y destruye su contenido', () => {
      const { dock, content } = setup();

      find(dock, '.dock-tab[data-panel-id="mapa"] .dock-tab-close').click();

      expect(sketch(dock.model.state)).toBe('H[>(lista*) (camara*)]');
      expect(content('mapa').dispose).toHaveBeenCalledOnce();
      expect(visible(dock)).toEqual(['camara', 'lista']);
    });

    it('cerrar el último panel de un grupo quita el grupo', () => {
      const { dock } = setup();

      find(dock, '.dock-tab[data-panel-id="camara"] .dock-tab-close').click();

      expect(dock.element.querySelectorAll('.dock-grid-cell')).toHaveLength(1);
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
      expect(box(panel(dock, 'mapa'))).toEqual([0, 0, 800, 600]);
    });

    it('arrastrar un sash cambia el tamaño de los grupos y de su contenido', () => {
      const { dock, content } = setup();
      const sash = find(dock, '.dock-sash');

      pointer(sash, 'pointerdown', { clientX: 300, clientY: 100 });
      pointer(sash, 'pointermove', { clientX: 350, clientY: 100 });
      pointer(sash, 'pointerup', { clientX: 350, clientY: 100 });

      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 350, 600]);
      expect(box(panel(dock, 'camara'))).toEqual([350, 0, 450, 600]);
      expect(content('camara').layout).toHaveBeenLastCalledWith(450, 600);
    });
  });

  describe('arrastrar y soltar', () => {
    it('arrastrar una pestaña al centro de otro grupo le pasa el panel', () => {
      const { dock, content } = setup();
      const element = panel(dock, 'mapa');

      dragTo(tab(dock, 'mapa'), [550, 300]);

      expect(sketch(dock.model.state)).toBe('H[(lista*) >(camara mapa*)]');
      expect(cell(dock, 'der').contains(tab(dock, 'mapa'))).toBe(true);
      // El contenido es el mismo nodo: solo ha cambiado de sitio.
      expect(panel(dock, 'mapa')).toBe(element);
      expect(box(element)).toEqual([300, 0, 500, 600]);
      expect(content('mapa').dispose).not.toHaveBeenCalled();
    });

    it('arrastrarla a un lado de un grupo abre un hueco nuevo', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'lista'), [550, 560]);

      expect(sketch(dock.model.state)).toBe('H[(mapa*) V[(camara*) >(lista*)]]');
      expect(box(panel(dock, 'lista'))).toEqual([300, 300, 500, 300]);
    });

    it('pulsar una pestaña sin moverla solo enseña su panel', () => {
      const { dock } = setup();

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 150, clientY: 10 });
      pointer(document.body, 'pointerup', { clientX: 150, clientY: 10 });

      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');
      expect(dock.element.querySelector('.dock-drop-overlay')).toBeNull();
    });

    it('mientras se arrastra enseña dónde caería, por encima de los paneles', () => {
      const { dock } = setup();

      dragTo(tab(dock, 'lista'), [320, 300], { drop: false });

      expect(dock.element.classList.contains('dock-dragging')).toBe(true);
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 0, 250, 600]);
      expect(find(dock, '.dock-drag-ghost').textContent).toBe('Lista');
      expect([...dock.element.children].map((child) => child.className)).toEqual([
        'dock-grid',
        'dock-panels',
        'dock-drop-overlay',
        'dock-drag-ghost',
      ]);
      // El layout no cambia hasta soltar.
      expect(dock.element.querySelectorAll('.dock-grid-cell')).toHaveLength(2);

      pointer(document.body, 'pointerup', { clientX: 320, clientY: 300 });

      expect(dock.element.querySelector('.dock-drop-overlay, .dock-drag-ghost')).toBeNull();
      expect(dock.element.classList.contains('dock-dragging')).toBe(false);
      expect(dock.element.querySelectorAll('.dock-grid-cell')).toHaveLength(3);
    });

    it('arrastrar la cabecera, fuera de las pestañas, mueve el grupo entero', () => {
      const { dock } = setup();

      dragTo(find(dock, '.dock-grid-cell[data-group-id="izq"] .dock-tabs'), [780, 300]);

      expect(sketch(dock.model.state)).toBe('H[(camara*) >(mapa* lista)]');
      // Al salir `izq`, `der` se queda solo; al volver, se reparten el hueco a medias.
      expect(box(cell(dock, 'izq'))).toEqual([400, 0, 400, 600]);
    });

    it('una cabecera propia también arrastra su grupo', () => {
      const { dock } = setup({
        header: 'propia',
        headers: {
          propia: ({ group }) => {
            const element = document.createElement('div');
            element.className = `cabecera-${group.id}`;
            return { element };
          },
        },
      });

      dragTo(find(dock, '.cabecera-der'), [60, 300]);

      expect(sketch(dock.model.state)).toBe('H[>(camara*) (mapa* lista)]');
    });

    it('soltar entre dos pestañas deja el panel en ese sitio', () => {
      fakeHeaderHeight(() => 32);
      const { dock } = setup();
      vi.spyOn(tab(dock, 'camara'), 'getBoundingClientRect').mockReturnValue(
        /** @type {DOMRect} */ ({ left: 300, right: 400, top: 0, bottom: 32, width: 100, height: 32 }),
      );

      dragTo(tab(dock, 'lista'), [320, 16], { drop: false });
      const overlay = find(dock, '.dock-drop-overlay');
      expect(overlay.classList.contains('dock-drop-overlay-insert')).toBe(true);
      expect(box(overlay)).toEqual([299, 0, 2, 32]);

      pointer(document.body, 'pointerup', { clientX: 320, clientY: 16 });
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(lista* camara)]');
    });

    it('en el centro de un grupo sin cabecera, el panel se intercambia con el que tiene', () => {
      const { dock } = setup();
      dock.model.dispatch({ type: 'updateGroup', groupId: 'der', changes: { header: 'none' } });

      dragTo(tab(dock, 'lista'), [560, 300], { drop: false });
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 0, 500, 600]);

      pointer(document.body, 'pointerup', { clientX: 560, clientY: 300 });
      expect(sketch(dock.model.state)).toBe('H[(mapa camara*) >(lista*)]');
    });

    it('a los lados de un grupo sin cabecera, el panel abre un hueco nuevo', () => {
      const { dock } = setup();
      dock.model.dispatch({ type: 'updateGroup', groupId: 'der', changes: { header: 'none' } });

      dragTo(tab(dock, 'lista'), [700, 300]);

      expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*) >(lista*)]');
    });

    it('sobre una cabecera propia con `swap`, el panel se intercambia con el del grupo', () => {
      fakeHeaderHeight(() => 32);
      const { dock, content } = setup({
        headers: { camara: () => ({ element: document.createElement('div'), swap: true }) },
      });
      dock.updateGroup('der', { header: 'camara' });
      const element = panel(dock, 'camara');

      dragTo(tab(dock, 'lista'), [560, 16], { drop: false });
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 0, 500, 600]);

      pointer(document.body, 'pointerup', { clientX: 560, clientY: 16 });
      expect(sketch(dock.model.state)).toBe('H[(mapa camara*) >(lista*)]');
      // Ninguno de los dos se ha recargado.
      expect(panel(dock, 'camara')).toBe(element);
      expect(content('camara').dispose).not.toHaveBeenCalled();
    });

    it('`canDrop` decide dónde se puede soltar', () => {
      const canDrop = vi.fn(({ command }) => command.target?.position !== 'center');
      const { dock } = setup({ canDrop });

      dragTo(tab(dock, 'lista'), [550, 300], { drop: false });
      expect(dock.element.querySelector('.dock-drop-overlay')).toHaveProperty('hidden', true);
      expect(canDrop).toHaveBeenCalledWith({
        source: { panelId: 'lista' },
        command: { type: 'movePanel', panelId: 'lista', target: { groupId: 'der', position: 'center' } },
      });

      pointer(document.body, 'pointerup', { clientX: 550, clientY: 300 });
      // Pulsar la pestaña la ha puesto a la vista; el panel no se ha movido.
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');

      dragTo(tab(dock, 'lista'), [550, 560]);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) V[(camara*) >(lista*)]]');
    });

    it('si `canDrop` falla, avisa a `onError` y ahí no se puede soltar', () => {
      const error = new Error('canDrop roto');
      const { dock, onError } = setup({
        canDrop: () => {
          throw error;
        },
      });

      dragTo(tab(dock, 'lista'), [550, 300]);

      expect(onError).toHaveBeenCalledWith(error);
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');
    });

    it('`startDrag` arrastra un panel desde cualquier elemento de su contenido', () => {
      const { dock, content } = setup();
      const handle = content('camara').element;
      handle.addEventListener('pointerdown', (event) => dock.startDrag(event, { panelId: 'camara' }));

      dragTo(handle, [60, 300]);

      expect(sketch(dock.model.state)).toBe('H[>(camara*) (mapa* lista)]');
    });

    it('`startDrag` con un panel nuevo lo añade al soltarlo, aunque se arrastre desde fuera del dock', () => {
      const { dock, content } = setup();
      const chip = document.body.appendChild(document.createElement('button'));
      chip.addEventListener('pointerdown', (event) => {
        dock.startDrag(event, { panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' } });
      });

      dragTo(chip, [550, 560]);

      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) V[(camara*) >(nuevo*)]]');
      expect(content('nuevo').element.isConnected).toBe(true);
    });

    it('`startDrag` devuelve `false` si no hay nada que arrastrar', () => {
      const { dock } = setup();
      const event = new PointerEvent('pointerdown', { pointerId: 1, button: 0 });

      expect(dock.startDrag(event, { panelId: 'no-existe' })).toBe(false);
      expect(dock.startDrag(event, { panelId: 'mapa' })).toBe(true);
    });

    it('si el layout cambia a mitad del arrastre, lo que se enseña se vuelve a calcular', () => {
      const { dock } = setup();
      dragTo(tab(dock, 'lista'), [550, 300], { drop: false });
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 0, 500, 600]);

      dock.model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([400, 0, 400, 600]);

      // Con el dock más ancho, el puntero queda junto al borde izquierdo de `der`.
      dock.layout(1000, 600);
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([500, 0, 250, 600]);
    });

    it('si el panel que se arrastra se cierra, el arrastre se cancela', () => {
      const { dock } = setup();
      dragTo(tab(dock, 'lista'), [550, 300], { drop: false });

      dock.model.dispatch({ type: 'removePanel', panelId: 'lista' });

      expect(dock.element.querySelector('.dock-drop-overlay')).toBeNull();
      expect(dock.element.classList.contains('dock-dragging')).toBe(false);
    });

    it('funciona en el documento del contenedor, no en el global', () => {
      const other = document.implementation.createHTMLDocument('popout');
      const dock = createDock(createContainer(other), { layout: twoGroups() });
      docks.push(dock);
      dock.layout(800, 600);

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 0, clientY: 0 });
      pointer(other.body, 'pointermove', { clientX: 550, clientY: 300, buttons: 1 });
      expect(find(dock, '.dock-drop-overlay').ownerDocument).toBe(other);

      pointer(other.body, 'pointerup', { clientX: 550, clientY: 300 });
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)]');
    });
  });

  describe('eventos del arrastre', () => {
    /** @param {Dock} dock */
    const record = (dock) => {
      /** @type {unknown[]} */
      const log = [];
      dock.onDidStartDrag(({ source }) => log.push(['start', source]));
      dock.onDidEndDrag(({ source, command }) => log.push(['end', source, command?.type, sketch(dock.model.state)]));
      return log;
    };

    it('avisa de que empieza cuando la pulsación pasa a ser un arrastre, y de que termina al soltar', () => {
      const { dock } = setup();
      const log = record(dock);

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 0, clientY: 0 });
      expect(log).toEqual([]);
      pointer(document.body, 'pointermove', { clientX: 550, clientY: 300, buttons: 1 });
      expect(log).toEqual([['start', { panelId: 'lista' }]]);
      pointer(document.body, 'pointerup', { clientX: 550, clientY: 300 });

      // El evento llega con el comando ya aplicado.
      expect(log[1]).toEqual(['end', { panelId: 'lista' }, 'movePanel', 'H[(mapa*) >(camara lista*)]']);
      expect(log).toHaveLength(2);
    });

    it('si se cancela, termina sin comando', () => {
      const { dock } = setup();
      const log = record(dock);

      dragTo(tab(dock, 'lista'), [550, 300], { drop: false });
      dock.dragAndDrop = false;

      expect(log[1]).toEqual(['end', { panelId: 'lista' }, undefined, 'H[>(mapa lista*) (camara*)]']);
    });

    it('una pulsación que no llega a arrastre no avisa de nada', () => {
      const { dock } = setup();
      const log = record(dock);

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 0, clientY: 0 });
      pointer(document.body, 'pointerup', { clientX: 0, clientY: 0 });

      expect(log).toEqual([]);
    });

    it('quien oye que empieza puede cancelarlo', () => {
      const { dock } = setup();
      const log = record(dock);
      dock.onDidStartDrag(() => {
        dock.dragAndDrop = false;
      });

      dragTo(tab(dock, 'lista'), [550, 300]);

      expect(log.map((entry) => /** @type {unknown[]} */ (entry)[0])).toEqual(['start', 'end']);
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');
      expect(dock.element.querySelector('.dock-drop-overlay')).toBeNull();
    });
  });

  describe('mover sin recargar', () => {
    it('al pasar un panel a otro grupo, su contenido sigue siendo el mismo nodo en el mismo sitio del DOM', () => {
      const { dock, content, texto } = setup();
      const element = panel(dock, 'mapa');
      const parent = element.parentElement;

      dock.model.dispatch({ type: 'movePanel', panelId: 'mapa', target: { groupId: 'der' } });

      expect(panel(dock, 'mapa')).toBe(element);
      expect(element.parentElement).toBe(parent);
      expect(box(element)).toEqual([300, 0, 500, 600]);
      expect(content('mapa').dispose).not.toHaveBeenCalled();
      // `mapa` no se vuelve a crear; `lista` se crea porque ahora se ve.
      expect(texto.mock.calls.map(([context]) => context.panel.id)).toEqual(['mapa', 'camara', 'lista']);
    });

    it('la pestaña pasa al otro grupo', () => {
      const { dock } = setup();

      dock.model.dispatch({ type: 'movePanel', panelId: 'mapa', target: { groupId: 'der' } });

      expect(cell(dock, 'der').contains(tab(dock, 'mapa'))).toBe(true);
      expect(cell(dock, 'izq').querySelectorAll('.dock-tab')).toHaveLength(1);
    });
  });

  describe('cabeceras', () => {
    it('con `header: "none"` los grupos no tienen cabecera', () => {
      const { dock } = setup({ header: 'none' });

      expect(dock.element.querySelectorAll('.dock-group-header')).toHaveLength(0);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });

    it('un grupo puede pedir una cabecera propia', () => {
      const element = document.createElement('div');
      element.className = 'barra-camara';
      const camera = vi.fn(() => ({ element }));
      const { dock } = setup({ headers: { camera } });

      dock.model.dispatch({ type: 'updateGroup', groupId: 'der', changes: { header: 'camera' } });

      expect(cell(dock, 'der').querySelector('.dock-group-header')?.firstElementChild).toBe(element);
      expect(cell(dock, 'izq').querySelector('.dock-tabs')).not.toBeNull();
      expect(camera).toHaveBeenCalledExactlyOnceWith({
        group: expect.objectContaining({ id: 'der' }),
        dock,
        actions: cell(dock, 'der').querySelector('.dock-group-actions'),
      });
    });

    it('un plugin añade acciones a la cabecera de cada grupo, a las que hay y a las que vengan', () => {
      /** @type {string[]} */
      const disposed = [];
      const { dock } = setup({
        plugins: [
          ({ decorateHeaders }) =>
            decorateHeaders(({ groupId, actions }) => {
              const button = document.createElement('button');
              button.className = 'accion';
              button.textContent = groupId;
              actions.append(button);
              return { dispose: () => void disposed.push(groupId) };
            }),
        ],
      });
      const names = () => [...dock.element.querySelectorAll('.dock-group-actions > .accion')].map((b) => b.textContent);

      expect(names()).toEqual(['izq', 'der']);
      // La zona de acciones va detrás de la cabecera, dentro de su hueco.
      expect(cell(dock, 'izq').querySelector('.dock-group-header')?.lastElementChild?.className).toBe(
        'dock-group-actions',
      );

      dock.addPanel({ id: 'nuevo', component: 'texto' }, { groupId: 'der', position: 'bottom' });
      expect(names()).toHaveLength(3);

      // Un grupo que se queda sin cabecera ya no tiene acciones.
      dock.updateGroup('izq', { header: 'none' });
      expect(disposed).toEqual(['izq']);
      expect(names()).toHaveLength(2);
    });

    it('al retirar el decorador se van sus acciones', () => {
      /** @type {import('../index.js').PluginContext | undefined} */
      let context;
      const { dock } = setup({ plugins: [(received) => void (context = received)] });
      const remove = vi.fn();

      const decoration = context?.decorateHeaders(() => ({ dispose: remove }));
      expect(remove).not.toHaveBeenCalled();

      decoration?.dispose();
      expect(remove).toHaveBeenCalledTimes(dock.groups.length);
    });

    it('si una cabecera propia falla, avisa a `onError` y el contenido se pinta', () => {
      const error = new Error('boom');
      const { dock, onError } = setup({
        header: 'rota',
        headers: {
          rota: () => {
            throw error;
          },
        },
      });

      expect(onError).toHaveBeenCalledWith(error);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });

    it('el contenido empieza debajo de la cabecera', () => {
      fakeHeaderHeight(() => 32);

      const { dock, content } = setup();

      expect(box(panel(dock, 'mapa'))).toEqual([0, 32, 300, 568]);
      expect(content('mapa').layout).toHaveBeenLastCalledWith(300, 568);
    });

    it('al quitar la cabecera de un grupo, su contenido ocupa todo el hueco', () => {
      fakeHeaderHeight(() => 32);
      const { dock, content } = setup();

      dock.model.dispatch({ type: 'updateGroup', groupId: 'izq', changes: { header: 'none' } });

      expect(box(panel(dock, 'mapa'))).toEqual([0, 0, 300, 600]);
      expect(box(panel(dock, 'camara'))).toEqual([300, 32, 500, 568]);
      expect(content('mapa').layout).toHaveBeenLastCalledWith(300, 600);
    });
  });

  describe('métodos y consultas', () => {
    it('`addPanel` añade al grupo activo y devuelve el panel, con el id que se le genera', () => {
      const { dock } = setup();

      const added = dock.addPanel({ component: 'texto', title: 'Nuevo' });

      expect(added).toEqual({ id: expect.any(String), component: 'texto', title: 'Nuevo' });
      expect(dock.findPanel(added.id)).toEqual({ panel: added, group: dock.findGroup('izq'), index: 2 });
      expect(dock.activePanel).toBe(added);
      expect(visible(dock)).toEqual(['camara', added.id]);
    });

    it('`addPanel` admite un destino y no activar el panel', () => {
      const { dock } = setup();

      const added = dock.addPanel(
        { id: 'nuevo', component: 'texto' },
        { groupId: 'der', position: 'bottom', activate: false },
      );

      expect(added.id).toBe('nuevo');
      expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) V[(camara*) (nuevo*)]]');
    });

    it('cada método aplica su comando', () => {
      const { dock } = setup();
      const now = () => sketch(dock.model.state);

      dock.setActivePanel('lista');
      expect(now()).toBe('H[>(mapa lista*) (camara*)]');

      dock.movePanel('lista', { groupId: 'der', index: 0 });
      expect(now()).toBe('H[(mapa*) >(lista* camara)]');

      dock.swapPanels('mapa', 'camara');
      expect(now()).toBe('H[(camara*) >(lista mapa*)]');

      dock.updatePanel('mapa', { title: 'Plano' });
      expect(dock.findPanel('mapa')?.panel.title).toBe('Plano');

      dock.setActiveGroup('izq');
      expect(now()).toBe('H[>(camara*) (lista mapa*)]');

      dock.moveGroup('der', { position: 'top' });
      expect(now()).toBe('V[>(lista mapa*) (camara*)]');

      dock.swapGroups('izq', 'der');
      expect(now()).toBe('V[>(camara*) (lista mapa*)]');

      dock.updateGroup('der', { header: 'none', maximumHeight: 200 });
      expect(dock.findGroup('der')).toMatchObject({ header: 'none', maximumHeight: 200 });

      dock.removePanel('lista');
      expect(now()).toBe('V[>(camara*) (mapa*)]');

      dock.removeGroup('izq');
      expect(now()).toBe('>(mapa*)');
    });

    it('las consultas leen el layout del momento', () => {
      const { dock } = setup();

      expect(dock.panels.map((item) => item.id)).toEqual(['mapa', 'lista', 'camara']);
      expect(dock.groups.map((item) => item.id)).toEqual(['izq', 'der']);
      expect(dock.activeGroup).toBe(dock.groups[0]);
      expect(dock.activePanel).toBe(dock.panels[0]);
      expect(dock.findPanel('camara')).toEqual({ panel: dock.panels[2], group: dock.groups[1], index: 0 });
      expect(dock.findGroup('der')).toBe(dock.groups[1]);
      expect(dock.findPanel('z')).toBeUndefined();
      expect(dock.findGroup('root')).toBeUndefined();

      dock.removeGroup('izq');
      dock.removeGroup('der');

      expect(dock.panels).toEqual([]);
      expect(dock.groups).toEqual([]);
      expect(dock.activePanel).toBeUndefined();
      expect(dock.activeGroup).toBeUndefined();
    });

    it('un método que no se puede aplicar lanza `LayoutError` y no cambia nada', () => {
      const { dock } = setup();
      const before = dock.model.state;

      expect(() => dock.removePanel('z')).toThrow(LayoutError);
      expect(() => dock.moveGroup('izq', { groupId: 'z' })).toThrow(expect.objectContaining({ code: 'unknown-group' }));
      expect(() => dock.addPanel({ id: 'mapa' })).toThrow(expect.objectContaining({ code: 'duplicate-id' }));

      expect(dock.model.state).toBe(before);
    });

    it('`JSON.stringify(dock)` guarda el layout y `fromJSON` lo recupera sin recargar los paneles que siguen', () => {
      const { dock, texto } = setup();
      const saved = JSON.parse(JSON.stringify(dock));
      expect(saved).toMatchObject({ version: 1, activeGroupId: 'izq' });

      dock.removePanel('lista');
      dock.movePanel('camara', { groupId: 'izq' });
      dock.fromJSON(saved);

      expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)]');
      expect(dock.toJSON()).toEqual(saved);
      // Los contenidos de `mapa` y `camara` son los del principio.
      expect(texto).toHaveBeenCalledTimes(2);
    });
  });

  describe('eventos', () => {
    /**
     * Apunta, en orden, todo lo que emite el dock: `+id` y `-id` para los
     * paneles que entran y salen, `antes→después` para el panel activo y el
     * tipo del comando para el cambio de layout.
     *
     * @param {Dock} dock
     */
    const record = (dock) => {
      /** @type {string[]} */
      const log = [];
      dock.onDidAddPanel(({ panel }) => log.push(`+${panel.id}`));
      dock.onDidRemovePanel(({ panel }) => log.push(`-${panel.id}`));
      dock.onDidActivePanelChange(({ panel, previous }) => log.push(`${previous?.id ?? '∅'}→${panel?.id ?? '∅'}`));
      dock.onDidLayoutChange(({ command }) => log.push(command.type));
      return log;
    };

    it('avisa de cada panel que entra, con el cambio ya pintado', () => {
      const { dock } = setup();
      /** @type {unknown[]} */
      const seen = [];
      dock.onDidAddPanel(({ panel }) => seen.push([panel.id, panel.title, visible(dock)]));

      dock.model.dispatch({
        type: 'addPanel',
        panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' },
        target: { groupId: 'der' },
      });

      expect(seen).toEqual([['nuevo', 'Nuevo', ['mapa', 'nuevo']]]);
    });

    it('avisa de cada panel que sale, y después del nuevo panel activo y del cambio', () => {
      const { dock } = setup();
      const log = record(dock);

      dock.model.dispatch({ type: 'removeGroup', groupId: 'izq' });

      expect(log).toEqual(['-mapa', '-lista', 'mapa→camara', 'removeGroup']);
    });

    describe('de los grupos', () => {
      /**
       * Como `record`, con los grupos: `+[id]` y `-[id]` para los que
       * aparecen y desaparecen y `[antes→después]` para el que tiene el foco.
       *
       * @param {Dock} dock
       */
      const recordGroups = (dock) => {
        /** @type {string[]} */
        const log = [];
        dock.onDidAddPanel(({ panel }) => log.push(`+${panel.id}`));
        dock.onDidRemovePanel(({ panel }) => log.push(`-${panel.id}`));
        dock.onDidAddGroup(({ group }) => log.push(`+[${group.id}]`));
        dock.onDidRemoveGroup(({ group }) => log.push(`-[${group.id}]`));
        dock.onDidActiveGroupChange(({ group, previous }) => log.push(`[${previous?.id ?? '∅'}→${group?.id ?? '∅'}]`));
        dock.onDidLayoutChange(({ command }) => log.push(command.type));
        return log;
      };

      it('avisa del grupo que aparece antes que de su panel, con el cambio ya pintado', () => {
        const { dock } = setup();
        const log = recordGroups(dock);
        /** @type {boolean[]} */
        const painted = [];
        dock.onDidAddGroup(({ group }) => painted.push(cell(dock, group.id).isConnected));

        const added = dock.addPanel({ id: 'nuevo', component: 'texto' }, { position: 'right' });

        const { group } = /** @type {NonNullable<ReturnType<Dock['findPanel']>>} */ (dock.findPanel(added.id));
        expect(log).toEqual([`+[${group.id}]`, '+nuevo', `[izq→${group.id}]`, 'addPanel']);
        expect(painted).toEqual([true]);
      });

      it('avisa del grupo que desaparece después que de sus paneles, y del que recibe el foco', () => {
        const { dock } = setup();
        const log = recordGroups(dock);

        dock.removeGroup('izq');

        expect(log).toEqual(['-mapa', '-lista', '-[izq]', '[izq→der]', 'removeGroup']);
      });

      it('un grupo que se funde con otro desaparece, sin que salga ningún panel', () => {
        const { dock } = setup();
        const log = recordGroups(dock);

        dock.moveGroup('der', { groupId: 'izq' });

        expect(log).toEqual(['-[der]', 'moveGroup']);
      });

      it('un grupo que solo cambia, o que pasa a una ventana, ni aparece ni desaparece', () => {
        const { dock } = setup();
        const log = recordGroups(dock);

        dock.updateGroup('izq', { header: 'none' });
        dock.setActivePanel('lista');
        dock.moveGroup('der', { position: 'window' });

        expect(log).toEqual(['updateGroup', 'setActivePanel', '[izq→der]', 'moveGroup']);
      });

      it('con el foco, el evento trae el grupo anterior tal como estaba', () => {
        const { dock } = setup();
        /** @type {unknown[]} */
        const seen = [];
        dock.onDidActiveGroupChange(({ group, previous }) => seen.push([group?.id, previous?.panels.length]));

        dock.setActiveGroup('der');
        dock.removeGroup('der');
        dock.removeGroup('izq');

        expect(seen).toEqual([
          ['der', 2],
          ['izq', 1],
          [undefined, 2],
        ]);
      });

      it('cargar un layout avisa de los grupos que cambian de id', () => {
        const { dock } = setup();
        const log = recordGroups(dock);

        dock.fromJSON({ version: 1, root: { type: 'group', id: 'izq', panels: [{ id: 'mapa', component: 'texto' }] } });

        expect(log).toEqual(['-lista', '-camara', '-[der]', 'load']);
      });
    });

    it('mover un panel de grupo no lo saca ni lo mete', () => {
      const { dock } = setup();
      const log = record(dock);

      dock.model.dispatch({ type: 'movePanel', panelId: 'lista', target: { groupId: 'der' } });

      expect(log).toEqual(['mapa→lista', 'movePanel']);
    });

    it('el panel activo cambia con la pestaña a la vista y con el foco, no con sus datos', () => {
      const { dock } = setup();
      const log = record(dock);

      dock.model.dispatch({ type: 'setActivePanel', panelId: 'lista' });
      dock.model.dispatch({ type: 'setActiveGroup', groupId: 'der' });
      dock.model.dispatch({ type: 'setActiveGroup', groupId: 'der' });
      dock.model.dispatch({ type: 'updatePanel', panelId: 'camara', changes: { title: 'Patio' } });

      expect(log).toEqual(['mapa→lista', 'setActivePanel', 'lista→camara', 'setActiveGroup', 'updatePanel']);
    });

    it('al cargar otro layout avisa de los que salen y de los que entran, no de los que siguen', () => {
      const { dock } = setup();
      const log = record(dock);

      dock.model.fromJSON({
        version: 1,
        root: {
          type: 'group',
          panels: [
            { id: 'camara', component: 'texto' },
            { id: 'otro', component: 'texto' },
          ],
        },
      });

      expect(log).toEqual(['-mapa', '-lista', '+otro', 'mapa→camara', 'load']);
    });

    it('al quedarse vacío deja de haber panel activo', () => {
      const { dock } = setup();
      dock.model.dispatch({ type: 'removeGroup', groupId: 'izq' });
      const log = record(dock);

      dock.model.dispatch({ type: 'removePanel', panelId: 'camara' });

      expect(log).toEqual(['-camara', 'camara→∅', 'removePanel']);
    });

    it('si un listener despacha otro comando, los avisos de cada cambio llegan juntos y en orden', () => {
      const { dock } = setup();
      const log = record(dock);
      dock.onDidAddPanel(({ panel }) => {
        if (panel.id === 'a') dock.model.dispatch({ type: 'addPanel', panel: { id: 'b', component: 'texto' } });
      });

      dock.model.dispatch({ type: 'addPanel', panel: { id: 'a', component: 'texto' } });

      expect(log).toEqual(['+a', 'mapa→a', 'addPanel', '+b', 'a→b', 'addPanel']);
    });

    it('el error de un listener va a `onError` y no corta a los demás ni al dock', () => {
      const { dock, onError } = setup();
      const error = new Error('listener roto');
      const after = vi.fn();
      dock.onDidLayoutChange(() => {
        throw error;
      });
      dock.onDidLayoutChange(after);

      dock.model.dispatch({ type: 'setActivePanel', panelId: 'lista' });

      expect(onError).toHaveBeenCalledWith(error);
      expect(after).toHaveBeenCalledTimes(1);
      // El contenido de `lista` se crea al enseñarla: va detrás en el DOM.
      expect(visible(dock)).toEqual(['camara', 'lista']);
    });

    it('se pueden dejar de escuchar, y desmontar el dock no avisa de nada', () => {
      const { dock } = setup();
      const dropped = vi.fn();
      const kept = vi.fn();
      const subscription = dock.onDidLayoutChange(dropped);
      dock.onDidRemovePanel(kept);

      subscription.dispose();
      dock.model.dispatch({ type: 'setActivePanel', panelId: 'lista' });
      dock.dispose();

      expect(dropped).not.toHaveBeenCalled();
      expect(kept).not.toHaveBeenCalled();
    });
  });

  describe('opciones', () => {
    it('los grupos miden al menos 100 de ancho y 80 de alto', () => {
      const { dock } = setup();

      dock.model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [1, 999] });
      expect(box(cell(dock, 'izq'))[2]).toBe(100);

      dock.model.dispatch({ type: 'movePanel', panelId: 'camara', target: { groupId: 'izq', position: 'bottom' } });
      const branch = /** @type {import('../model/layout.js').BranchNode} */ (dock.model.state.root);
      dock.model.dispatch({ type: 'setSizes', branchId: branch.id, sizes: [999, 1] });
      expect(box(panel(dock, 'camara'))[3]).toBe(80);
    });

    it('`minimumGroupWidth` y `minimumGroupHeight` cambian esos mínimos', () => {
      const { dock } = setup({ minimumGroupWidth: 250, minimumGroupHeight: 0 });

      dock.model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [1, 999] });

      expect(box(cell(dock, 'izq'))[2]).toBe(250);
    });

    it('`locked` impide arrastrar los sashes, y se puede cambiar después', () => {
      const { dock } = setup({ locked: true });
      const grid = find(dock, '.dock-grid');

      expect(dock.locked).toBe(true);
      expect(grid.classList.contains('dock-grid-locked')).toBe(true);

      dock.locked = false;

      expect(dock.locked).toBe(false);
      expect(grid.classList.contains('dock-grid-locked')).toBe(false);
    });

    it('una cabecera propia puede consultar el dock mientras se crea', () => {
      /** @type {unknown[]} */
      const seen = [];
      const { onError } = setup({
        locked: true,
        header: 'propia',
        headers: {
          propia: ({ dock }) => {
            seen.push(dock.locked);
            dock.layout(10, 10);
            return { element: document.createElement('div') };
          },
        },
      });

      expect(seen).toEqual([true, true]);
      expect(onError).not.toHaveBeenCalled();
    });

    it('por defecto se puede arrastrar; `dragAndDrop: false` lo impide', () => {
      expect(setup().dock.dragAndDrop).toBe(true);

      const { dock } = setup({ dragAndDrop: false });
      expect(dock.dragAndDrop).toBe(false);

      dragTo(tab(dock, 'lista'), [550, 300]);
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');
    });

    it('`dragAndDrop` se puede cambiar después, y al quitarlo cancela el arrastre en curso', () => {
      const { dock } = setup();
      dragTo(tab(dock, 'lista'), [550, 300], { drop: false });
      expect(dock.element.querySelector('.dock-drop-overlay')).not.toBeNull();

      dock.dragAndDrop = false;
      expect(dock.element.querySelector('.dock-drop-overlay')).toBeNull();

      dock.dragAndDrop = true;
      dragTo(tab(dock, 'lista'), [550, 300]);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)]');
    });

    it('por defecto no está bloqueado', () => {
      const { dock } = setup();

      expect(dock.locked).toBe(false);
    });

    it('el botón de cerrar dice `Cerrar` si no se da otro texto', () => {
      const { dock } = setup();

      expect(dock.labels.close).toBe('Cerrar');
      expect(find(dock, '.dock-tab-close').title).toBe('Cerrar');
    });

    it('`labels` cambia los textos, y no se pueden tocar después', () => {
      const { dock } = setup({ labels: { close: 'Close' } });

      expect(find(dock, '.dock-tab-close').title).toBe('Close');
      expect(Object.isFrozen(dock.labels)).toBe(true);
    });
  });

  describe('límites de tamaño de un grupo', () => {
    /**
     * El layout de dos grupos, con opciones en el de la izquierda.
     *
     * @param {import('../model/layout.js').GroupOptions} options
     */
    const withLimits = (options) => {
      const layout = twoGroups();
      Object.assign(/** @type {any} */ (layout.root).children[0], options);
      return layout;
    };

    it('mandan sobre los mínimos del dock', () => {
      const { dock } = setup({ layout: withLimits({ minimumWidth: 250 }) });

      dock.model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [1, 999] });

      expect(box(cell(dock, 'izq'))[2]).toBe(250);
    });

    it('un máximo por debajo del mínimo del dock también manda', () => {
      const { dock } = setup({ layout: withLimits({ maximumWidth: 60 }) });

      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 60, 600]);
      expect(box(cell(dock, 'der'))).toEqual([60, 0, 740, 600]);
    });

    it('con el mínimo igual al máximo, el grupo no cambia de ancho ni se puede arrastrar su sash', () => {
      const { dock } = setup({ layout: withLimits({ minimumWidth: 200, maximumWidth: 200 }) });

      expect(box(cell(dock, 'izq'))[2]).toBe(200);
      expect(find(dock, '.dock-sash').classList.contains('dock-sash-disabled')).toBe(true);

      dock.layout(1200, 600);

      expect(box(cell(dock, 'izq'))[2]).toBe(200);
      expect(box(cell(dock, 'der'))).toEqual([200, 0, 1000, 600]);
    });

    it('también limitan el alto', () => {
      const layout = twoGroups();
      Object.assign(/** @type {any} */ (layout.root), { orientation: 'vertical' });
      Object.assign(/** @type {any} */ (layout.root).children[1], { maximumHeight: 150.4 });
      const { dock } = setup({ layout });

      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 450]);
      expect(box(cell(dock, 'der'))).toEqual([0, 450, 800, 150]);
    });

    it('`updateGroup` los cambia sin recargar nada', () => {
      const { dock, texto } = setup();

      dock.model.dispatch({ type: 'updateGroup', groupId: 'izq', changes: { minimumWidth: 400 } });
      expect(box(cell(dock, 'izq'))[2]).toBe(400);
      expect(box(panel(dock, 'camara'))[2]).toBe(400);

      dock.model.dispatch({ type: 'updateGroup', groupId: 'izq', changes: { minimumWidth: undefined } });
      expect(box(cell(dock, 'izq'))[2]).toBe(300);
      expect(texto).toHaveBeenCalledTimes(2);
    });
  });

  describe('tamaño', () => {
    it('`minimumSize` es el tamaño por debajo del cual los grupos no caben', () => {
      const { dock } = setup({ minimumGroupWidth: 120, minimumGroupHeight: 90 });
      expect(dock.minimumSize).toEqual({ width: 240, height: 90 });

      dock.updateGroup('izq', { minimumWidth: 300, minimumHeight: 200 });
      expect(dock.minimumSize).toEqual({ width: 420, height: 200 });

      dock.addPanel({ id: 'abajo', component: 'texto' }, { groupId: 'der', position: 'bottom' });
      expect(dock.minimumSize).toEqual({ width: 420, height: 200 });

      dock.updateGroup('izq', { minimumHeight: 100 });
      expect(dock.minimumSize).toEqual({ width: 420, height: 180 });
    });

    it('`minimumSize` no cuenta las ventanas, y vale cero con el dock vacío', () => {
      const { dock } = setup();

      dock.moveGroup('der', { position: 'window' });
      expect(dock.minimumSize).toEqual({ width: 100, height: 80 });

      dock.removeGroup('izq');
      expect(dock.minimumSize).toEqual({ width: 0, height: 0 });
    });

    it('`layout` redondea hacia abajo para no salirse del contenedor', () => {
      const { dock } = setup({ size: null });

      dock.layout(800.6, 600.9);

      const [left, , width, height] = box(cell(dock, 'der'));
      expect(left + width).toBe(800);
      expect(height).toBe(600);
    });

    it('sin `ResizeObserver` no falla: el tamaño se da con `layout`', () => {
      expect(/** @type {any} */ (document.defaultView).ResizeObserver).toBeUndefined();

      const { dock } = setup();

      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });

    it('sigue por su cuenta el tamaño de su elemento raíz', () => {
      const observer = fakeResizeObserver();
      const { dock } = setup({ size: null });

      expect(observer().targets.has(dock.element)).toBe(true);
      observer().notify([dock.element, 1000.5, 400]);

      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 375, 400]);
      expect(box(panel(dock, 'camara'))).toEqual([375, 0, 625, 400]);
    });

    it('recoloca el contenido cuando cambia la altura de una cabecera', () => {
      const observer = fakeResizeObserver();
      let height = 32;
      fakeHeaderHeight(() => height);
      const { dock, content } = setup();
      const body = find(dock, '.dock-grid-cell[data-group-id="izq"] .dock-group-body');
      expect(observer().targets.has(body)).toBe(true);

      // Por ejemplo, porque el tema cambia `--dock-header-height`.
      height = 48;
      observer().notify([body, 300, 552]);

      expect(box(panel(dock, 'mapa'))).toEqual([0, 48, 300, 552]);
      expect(content('mapa').layout).toHaveBeenLastCalledWith(300, 552);
      // El otro grupo no se ha vuelto a medir.
      expect(box(panel(dock, 'camara'))).toEqual([300, 32, 500, 568]);
    });

    it('no recoloca nada si la zona de contenido cambia de tamaño pero no de márgenes', () => {
      const observer = fakeResizeObserver();
      fakeHeaderHeight(() => 32);
      const { dock, content } = setup();
      const body = find(dock, '.dock-grid-cell[data-group-id="izq"] .dock-group-body');
      const top = vi.spyOn(panel(dock, 'mapa').style, 'top', 'set');
      content('mapa').layout.mockClear();

      observer().notify([body, 300, 568]);

      expect(top).not.toHaveBeenCalled();
      expect(content('mapa').layout).not.toHaveBeenCalled();
    });

    it('deja de observar la zona de contenido de un grupo que desaparece', () => {
      const observer = fakeResizeObserver();
      const { dock } = setup();
      const body = find(dock, '.dock-grid-cell[data-group-id="der"] .dock-group-body');

      dock.model.dispatch({ type: 'removeGroup', groupId: 'der' });

      expect(observer().targets.has(body)).toBe(false);
      expect(observer().targets.size).toBe(2);
    });
  });

  describe('plugins', () => {
    /** Layout de dos grupos con `camara` en una ventana de 400 × 300 en (100, 50). */
    const floatingCamera = () => {
      const { dock, ...rest } = setup();
      dock.moveGroup('der', { position: 'window', bounds: { x: 100, y: 50, width: 400, height: 300 } });
      return { dock, ...rest };
    };

    it('`use` instala un plugin, que recibe el dock, y devuelve el dock para encadenar', () => {
      const { dock } = setup();
      const plugin = vi.fn();

      expect(dock.use(plugin)).toBe(dock);

      expect(plugin).toHaveBeenCalledTimes(1);
      expect(plugin.mock.calls[0][0].dock).toBe(dock);
    });

    it('la opción `plugins` los instala al crear el dock, en orden y con el dock ya montado', () => {
      /** @type {string[]} */
      const installed = [];
      /** @param {string} name */
      const plugin = (name) => (/** @type {PluginContext} */ context) => {
        installed.push(`${name}:${context.dock.panels.length}:${context.dock.element.isConnected}`);
      };

      setup({ plugins: [plugin('a'), plugin('b')] });

      expect(installed).toEqual(['a:3:true', 'b:3:true']);
    });

    it('lo que devuelve un plugin se libera al desmontar el dock', () => {
      const dispose = vi.fn();
      const { dock } = setup({ plugins: [() => ({ dispose })] });
      expect(dispose).not.toHaveBeenCalled();

      dock.dispose();
      dock.dispose();

      expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('un plugin que falla al instalarse avisa a `onError` y no impide instalar los demás', () => {
      const error = new Error('plugin roto');
      const next = vi.fn();
      const { dock, onError } = setup({
        plugins: [
          () => {
            throw error;
          },
          next,
        ],
      });

      expect(onError).toHaveBeenCalledWith(error);
      expect(next).toHaveBeenCalledTimes(1);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });

    it('`size` es el tamaño del dock, y cero mientras no lo tiene', () => {
      /** @type {PluginContext | undefined} */
      let context;
      const { dock } = setup({ size: null, plugins: [(received) => void (context = received)] });
      expect(context?.size).toEqual({ width: 0, height: 0 });

      dock.layout(800.6, 600.2);

      expect(context?.size).toEqual({ width: 800, height: 600 });
    });

    it('`decorateWindows` añade algo al marco de cada ventana y lo retira con ella', () => {
      const dispose = vi.fn();
      const { dock } = floatingCamera();
      dock.use(({ decorateWindows }) => {
        decorateWindows((frame) => {
          const badge = document.createElement('span');
          badge.className = 'insignia';
          badge.textContent = `${frame.id}:${frame.rect.width}×${frame.rect.height}`;
          frame.element.appendChild(badge);
          return { dispose };
        });
      });
      const [{ id }] = dock.windows;

      expect(find(dock, '.dock-window > .insignia').textContent).toBe(`${id}:400×300`);

      dock.moveGroup('der', { groupId: 'izq', position: 'right' });

      expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('`addDropResolver` decide dónde cae lo que se arrastra antes que el dock', () => {
      const { dock } = setup();
      dock.use(({ addDropResolver }) => {
        addDropResolver(({ shiftKey }) =>
          shiftKey ? { key: 'abajo', target: { groupId: 'der', position: 'bottom' } } : undefined,
        );
      });

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 0, clientY: 0, shiftKey: true });
      pointer(document.body, 'pointermove', { clientX: 100, clientY: 300, buttons: 1, shiftKey: true });
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 300, 500, 300]);

      pointer(document.body, 'pointerup', { clientX: 100, clientY: 300, shiftKey: true });
      expect(sketch(dock.model.state)).toBe('H[(mapa*) V[(camara*) >(lista*)]]');
    });

    it('si quien decide el destino falla, avisa a `onError` y decide el dock', () => {
      const error = new Error('resolver roto');
      const { dock, onError } = setup();
      dock.use(({ addDropResolver }) => {
        addDropResolver(() => {
          throw error;
        });
      });

      dragTo(tab(dock, 'lista'), [550, 300]);

      expect(onError).toHaveBeenCalledWith(error);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)]');
    });

    it('al retirar lo que añadió, deja de aplicarse', () => {
      const resolver = vi.fn();
      const decorator = vi.fn();
      const { dock } = floatingCamera();
      dock.use(({ addDropResolver, decorateWindows }) => {
        addDropResolver(resolver).dispose();
        decorateWindows(decorator).dispose();
      });
      expect(decorator).toHaveBeenCalledTimes(1);

      dock.movePanel('lista', { position: 'window' });
      dragTo(tab(dock, 'mapa'), [700, 500]);

      expect(decorator).toHaveBeenCalledTimes(1);
      expect(resolver).not.toHaveBeenCalled();
    });
  });

  describe('ventanas', () => {
    /**
     * Ventana con un grupo de un solo panel.
     *
     * @param {string} id
     * @param {string} groupId
     * @param {string} panelId
     * @param {[number, number, number, number]} bounds
     * @returns {WindowInput}
     */
    const floating = (id, groupId, panelId, [x, y, width, height]) => ({
      id,
      x,
      y,
      width,
      height,
      root: { type: 'group', id: groupId, panels: [{ id: panelId, component: 'texto', title: panelId }] },
    });

    /**
     * El layout de dos grupos y, flotando encima, la ventana `w1` con el
     * grupo `flota` y el panel `plano`.
     *
     * @param {...WindowInput} more Más ventanas, encima de esa.
     * @returns {LayoutInput}
     */
    const withWindow = (...more) => ({
      ...twoGroups(),
      windows: [floating('w1', 'flota', 'plano', [100, 50, 400, 300]), ...more],
    });

    /**
     * @param {Dock} dock
     * @param {string} windowId
     */
    const frame = (dock, windowId) => find(dock, `.dock-window[data-window-id="${windowId}"]`);

    /** Nivel al que está apilado un marco. @param {HTMLElement} element */
    const level = (element) => element.style.getPropertyValue('--dock-window-z');

    it('pinta un marco por ventana, con sus grupos dentro, en el sitio que dicen sus medidas', () => {
      const { dock } = setup({ layout: withWindow() });

      expect(frame(dock, 'w1').parentElement).toBe(dock.element);
      expect(box(frame(dock, 'w1'))).toEqual([100, 50, 400, 300]);
      expect(frame(dock, 'w1').contains(cell(dock, 'flota'))).toBe(true);
      expect(box(cell(dock, 'flota'))).toEqual([0, 0, 400, 300]);
      expect(frame(dock, 'w1').contains(tab(dock, 'plano'))).toBe(true);
    });

    it('el layout principal sigue ocupando todo el dock, sin los grupos de las ventanas', () => {
      const { dock } = setup({ layout: withWindow() });
      const grid = find(dock, ':scope > .dock-grid');

      expect(grid.querySelectorAll('.dock-grid-cell')).toHaveLength(2);
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 300, 600]);
      expect(box(cell(dock, 'der'))).toEqual([300, 0, 500, 600]);
    });

    it('el contenido de sus paneles va con el de los demás, colocado un nivel por encima del marco', () => {
      fakeHeaderHeight(() => 32);
      const { dock } = setup({ layout: withWindow() });
      const element = panel(dock, 'plano');

      expect(element.parentElement).toBe(panel(dock, 'mapa').parentElement);
      expect(box(element)).toEqual([100, 82, 400, 268]);
      expect(level(frame(dock, 'w1'))).toBe('10');
      expect(element.style.zIndex).toBe('11');
      expect(panel(dock, 'mapa').style.zIndex).toBe('');
      expect(visible(dock)).toEqual(['mapa', 'camara', 'plano']);
    });

    it('al pasar un panel a una ventana, su contenido sigue siendo el mismo nodo en el mismo sitio del DOM', () => {
      const { dock, content, texto } = setup();
      const element = panel(dock, 'camara');
      const parent = element.parentElement;

      dock.movePanel('camara', { position: 'window', bounds: { x: 20, y: 30, width: 300, height: 200 } });

      expect(panel(dock, 'camara')).toBe(element);
      expect(element.parentElement).toBe(parent);
      expect(box(element)).toEqual([20, 30, 300, 200]);
      expect(element.style.zIndex).toBe('11');
      expect(content('camara').dispose).not.toHaveBeenCalled();
      expect(texto).toHaveBeenCalledTimes(2);
      // El layout principal se queda con el otro grupo.
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
    });

    it('y al volver al layout principal, también', () => {
      const { dock, content, texto } = setup({ layout: withWindow() });
      const element = panel(dock, 'plano');

      dock.movePanel('plano', { groupId: 'der' });

      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(dock.windows).toEqual([]);
      expect(panel(dock, 'plano')).toBe(element);
      expect(box(element)).toEqual([300, 0, 500, 600]);
      expect(element.style.zIndex).toBe('');
      expect(content('plano').dispose).not.toHaveBeenCalled();
      expect(texto).toHaveBeenCalledTimes(3);
    });

    it('un grupo que pasa a una ventana, o que vuelve, sigue con su cabecera y con su contenido en su sitio', () => {
      fakeHeaderHeight(() => 32);
      const { dock } = setup();
      const element = panel(dock, 'camara');

      dock.moveGroup('der', { position: 'window', bounds: { x: 50, y: 60, width: 300, height: 200 } });

      expect(frame(dock, dock.windows[0].id).contains(tab(dock, 'camara'))).toBe(true);
      expect(box(panel(dock, 'camara'))).toEqual([50, 92, 300, 168]);

      dock.moveGroup('der', { groupId: 'izq', position: 'right' });

      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(find(dock, ':scope > .dock-grid').contains(tab(dock, 'camara'))).toBe(true);
      expect(box(panel(dock, 'camara'))).toEqual([400, 32, 400, 568]);
      expect(panel(dock, 'camara')).toBe(element);
    });

    it('la última ventana queda encima, y dar el foco a un grupo sube la suya', () => {
      const { dock } = setup({ layout: withWindow(floating('w2', 'otra', 'notas', [300, 200, 300, 200])) });

      expect([level(frame(dock, 'w1')), level(frame(dock, 'w2'))]).toEqual(['10', '13']);
      expect([panel(dock, 'plano').style.zIndex, panel(dock, 'notas').style.zIndex]).toEqual(['11', '14']);

      dock.setActiveGroup('flota');

      expect([level(frame(dock, 'w1')), level(frame(dock, 'w2'))]).toEqual(['13', '10']);
      expect([panel(dock, 'plano').style.zIndex, panel(dock, 'notas').style.zIndex]).toEqual(['14', '11']);
      expect(frame(dock, 'w1').classList.contains('dock-window-active')).toBe(true);
      expect(frame(dock, 'w2').classList.contains('dock-window-active')).toBe(false);
      expect(dock.windows.map((item) => item.id)).toEqual(['w2', 'w1']);
    });

    it('pulsar en una ventana, en su cabecera o en su contenido, la sube', () => {
      const { dock, content } = setup({ layout: withWindow(floating('w2', 'otra', 'notas', [300, 200, 300, 200])) });

      pointer(tab(dock, 'plano'), 'pointerdown');
      expect(dock.windows.map((item) => item.id)).toEqual(['w2', 'w1']);

      pointer(content('notas').element, 'pointerdown');
      expect(dock.windows.map((item) => item.id)).toEqual(['w1', 'w2']);
      expect(level(frame(dock, 'w2'))).toBe('13');
    });

    it('una ventana que no cabe se pinta dentro del dock, sin cambiar sus medidas', () => {
      const { dock } = setup({ layout: withWindow() });

      dock.updateWindow('w1', { x: 700, y: 500 });

      expect(box(frame(dock, 'w1'))).toEqual([400, 300, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([400, 300, 400, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ x: 700, y: 500, width: 400, height: 300 });

      dock.layout(1200, 900);

      expect(box(frame(dock, 'w1'))).toEqual([700, 500, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([700, 500, 400, 300]);
    });

    it('si el dock encoge, la ventana encoge con él, pero no por debajo del mínimo de sus grupos', () => {
      const { dock, content } = setup({ layout: withWindow() });

      dock.layout(300, 200);
      expect(box(frame(dock, 'w1'))).toEqual([0, 0, 300, 200]);
      expect(content('plano').layout).toHaveBeenLastCalledWith(300, 200);

      dock.layout(60, 40);
      expect(box(frame(dock, 'w1'))).toEqual([0, 0, 100, 80]);
    });

    it('`removeWindow` la quita con sus paneles, y `windowOf` dice en cuál está un grupo', () => {
      const { dock } = setup({ layout: withWindow() });
      /** @type {string[]} */
      const removed = [];
      dock.onDidRemovePanel(({ panel }) => removed.push(panel.id));
      expect(dock.windowOf('flota')).toBe(dock.findWindow('w1'));
      expect(dock.windowOf('izq')).toBeUndefined();

      dock.removeWindow('w1');

      expect(dock.windows).toEqual([]);
      expect(removed).toEqual(['plano']);
      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(dock.windowOf('flota')).toBeUndefined();
      expect(() => dock.removeWindow('w1')).toThrow(LayoutError);
    });

    it('`updateWindow` la mueve y le cambia el tamaño, y su contenido la sigue', () => {
      const { dock, content } = setup({ layout: withWindow() });

      dock.updateWindow('w1', { x: 10, y: 20, width: 500, height: 400 });

      expect(box(frame(dock, 'w1'))).toEqual([10, 20, 500, 400]);
      expect(box(cell(dock, 'flota'))).toEqual([0, 0, 500, 400]);
      expect(box(panel(dock, 'plano'))).toEqual([10, 20, 500, 400]);
      expect(content('plano').layout).toHaveBeenLastCalledWith(500, 400);
    });

    it('se puede partir: sus grupos se reparten el marco y el sash que los separa se arrastra', () => {
      const { dock } = setup({ layout: withWindow() });

      dock.movePanel('camara', { groupId: 'flota', position: 'right' });

      expect(dock.element.querySelectorAll('.dock-window')).toHaveLength(1);
      expect(box(cell(dock, 'flota'))).toEqual([0, 0, 200, 300]);
      expect(box(panel(dock, 'camara'))).toEqual([300, 50, 200, 300]);

      const sash = find(dock, '.dock-window .dock-sash');
      pointer(sash, 'pointerdown', { clientX: 200, clientY: 0 });
      pointer(sash, 'pointermove', { clientX: 250, clientY: 0 });
      pointer(sash, 'pointerup', { clientX: 250, clientY: 0 });

      expect(box(cell(dock, 'flota'))).toEqual([0, 0, 250, 300]);
      expect(box(panel(dock, 'camara'))).toEqual([350, 50, 150, 300]);
    });

    it('`locked` también bloquea los sashes de las ventanas', () => {
      const { dock } = setup({ layout: withWindow() });
      dock.movePanel('camara', { groupId: 'flota', position: 'right' });
      const sash = find(dock, '.dock-window .dock-sash');

      dock.locked = true;
      expect(sash.classList.contains('dock-sash-disabled')).toBe(true);

      dock.locked = false;
      expect(sash.classList.contains('dock-sash-disabled')).toBe(false);
    });

    it('al cerrar su último panel, la ventana desaparece', () => {
      const { dock, content } = setup({ layout: withWindow() });
      const plano = content('plano');

      dock.removePanel('plano');

      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(plano.dispose).toHaveBeenCalledTimes(1);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });

    it('con el layout principal vacío también se pintan', () => {
      const { dock } = setup({ layout: { version: 1, root: null, windows: withWindow().windows } });

      expect(box(frame(dock, 'w1'))).toEqual([100, 50, 400, 300]);
      expect(visible(dock)).toEqual(['plano']);
      expect(box(panel(dock, 'plano'))).toEqual([100, 50, 400, 300]);
    });

    it('`fromJSON` cambia las ventanas por las del layout que carga', () => {
      const { dock } = setup({ layout: withWindow() });

      dock.fromJSON(twoGroups());
      expect(dock.element.querySelector('.dock-window')).toBeNull();

      dock.fromJSON(withWindow());
      expect(box(frame(dock, 'w1'))).toEqual([100, 50, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([100, 50, 400, 300]);
      expect(dock.toJSON().windows).toHaveLength(1);
    });

    it('`windows` y `findWindow` las consultan, y `groups` cuenta también sus grupos', () => {
      const { dock } = setup({ layout: withWindow() });

      expect(dock.windows.map((item) => item.id)).toEqual(['w1']);
      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300, root: { id: 'flota' } });
      expect(dock.findWindow('no-existe')).toBeUndefined();
      expect(dock.groups.map((item) => item.id)).toEqual(['izq', 'der', 'flota']);
    });

    it('si el tamaño lo da un `ResizeObserver`, las ventanas se ajustan con el dock', () => {
      const observer = fakeResizeObserver();
      const { dock } = setup({ layout: withWindow(), size: null });

      observer().notify([dock.element, 800, 600]);
      expect(box(frame(dock, 'w1'))).toEqual([100, 50, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([100, 50, 400, 300]);

      observer().notify([dock.element, 450, 600]);
      expect(box(frame(dock, 'w1'))).toEqual([50, 50, 400, 300]);
      expect(box(panel(dock, 'plano'))).toEqual([50, 50, 400, 300]);
    });

    describe('arrastrar y soltar', () => {
      /**
       * El layout de dos grupos y la ventana `w1`, de 400 × 300 en (100, 50),
       * con lo que se le indique.
       *
       * @param {WindowInput['root']} root
       * @returns {LayoutInput}
       */
      const withTree = (root) => ({ ...twoGroups(), windows: [{ id: 'w1', x: 100, y: 50, width: 400, height: 300, root }] });

      /**
       * @param {string} id
       * @param {...string} panelIds
       * @returns {import('../model/serialize.js').GroupInput}
       */
      const group = (id, ...panelIds) => ({
        type: 'group',
        id,
        panels: panelIds.map((panelId) => ({ id: panelId, component: 'texto', title: panelId })),
      });

      it('soltar sobre una ventana cae en ella, no en lo que tiene debajo', () => {
        const { dock } = setup({ layout: withWindow() });

        dragTo(tab(dock, 'lista'), [300, 200], { drop: false });
        // Al pulsar su pestaña, el panel se pone a la vista y se crea su contenido.
        const element = panel(dock, 'lista');
        expect(box(find(dock, '.dock-drop-overlay'))).toEqual([100, 50, 400, 300]);

        pointer(document.body, 'pointerup', { clientX: 300, clientY: 200 });
        expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1{>(plano lista*)}');
        expect(panel(dock, 'lista')).toBe(element);
        expect(box(element)).toEqual([100, 50, 400, 300]);
        expect(element.style.zIndex).toBe('11');
      });

      it('a un lado de uno de sus grupos, parte la ventana', () => {
        const { dock } = setup({ layout: withWindow() });

        dragTo(tab(dock, 'lista'), [460, 200], { drop: false });
        expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 50, 200, 300]);

        pointer(document.body, 'pointerup', { clientX: 460, clientY: 200 });
        expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1{H[(plano*) >(lista*)]}');
      });

      it('junto a un borde de la ventana, cae a ese lado de todo lo que hay en ella', () => {
        const { dock } = setup({
          layout: withTree({
            type: 'branch',
            id: 'col',
            orientation: 'vertical',
            children: [group('flota', 'plano'), group('abajo', 'notas')],
          }),
        });

        dragTo(tab(dock, 'lista'), [105, 100], { drop: false });
        const [left, top, , height] = box(find(dock, '.dock-drop-overlay'));
        expect([left, top, height]).toEqual([100, 50, 300]);

        pointer(document.body, 'pointerup', { clientX: 105, clientY: 100 });
        expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1{H[>(lista*) V[(plano*) (notas*)]]}');
      });

      it('la ventana de más arriba tapa a las que tiene debajo', () => {
        const { dock } = setup({ layout: withWindow(floating('w2', 'otra', 'notas', [250, 150, 300, 200])) });

        dragTo(tab(dock, 'lista'), [300, 200]);
        expect(frame(dock, 'w2').contains(tab(dock, 'lista'))).toBe(true);

        dock.setActiveGroup('flota');
        dragTo(tab(dock, 'mapa'), [300, 200]);
        expect(frame(dock, 'w1').contains(tab(dock, 'mapa'))).toBe(true);
      });

      it('un panel sale de su ventana al soltarlo en el layout principal', () => {
        const { dock } = setup({ layout: withTree(group('flota', 'plano', 'notas')) });

        dragTo(tab(dock, 'notas'), [650, 300]);

        expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara notas*)] w1{(plano*)}');
        expect(box(panel(dock, 'notas'))).toEqual([300, 0, 500, 600]);
        expect(panel(dock, 'notas').style.zIndex).toBe('');
      });

      it('sobre su propia ventana, un panel que no está solo en ella se queda', () => {
        const { dock } = setup({ layout: withTree(group('flota', 'plano', 'notas')) });

        dragTo(tab(dock, 'notas'), [300, 200]);

        expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w1{>(plano notas*)}');
      });

      it('la ventana que solo tiene el panel que se arrastra no cuenta: cae en lo que hay debajo', () => {
        const { dock } = setup({ layout: withWindow() });

        dragTo(tab(dock, 'plano'), [150, 300], { drop: false });
        expect(box(find(dock, '.dock-drop-overlay'))).toEqual([0, 0, 300, 600]);

        pointer(document.body, 'pointerup', { clientX: 150, clientY: 300 });
        expect(sketch(dock.model.state)).toBe('H[>(mapa lista plano*) (camara*)]');
        expect(dock.element.querySelector('.dock-window')).toBeNull();
      });

      it('la ventana que solo tiene el grupo que se arrastra, tampoco', () => {
        const { dock } = setup({ layout: withTree(group('flota', 'plano', 'notas')) });

        dragTo(find(dock, '.dock-window .dock-tabs'), [480, 300]);

        expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara plano* notas)]');
        expect(dock.windows).toEqual([]);
      });

      it('con el layout principal vacío, lo que se suelta fuera de las ventanas lo estrena', () => {
        const { dock } = setup({
          layout: { version: 1, root: null, windows: withTree(group('flota', 'plano', 'notas')).windows },
        });

        dragTo(tab(dock, 'notas'), [700, 500], { drop: false });
        expect(box(find(dock, '.dock-drop-overlay'))).toEqual([0, 0, 800, 600]);

        pointer(document.body, 'pointerup', { clientX: 700, clientY: 500 });
        expect(sketch(dock.model.state)).toBe('>(notas*) w1{(plano*)}');
        expect(box(panel(dock, 'notas'))).toEqual([0, 0, 800, 600]);
      });

      it('un panel nuevo también se puede soltar en una ventana', () => {
        const { dock, container } = setup({ layout: withWindow() });
        const handle = container.ownerDocument.createElement('button');
        container.ownerDocument.body.appendChild(handle);
        handle.addEventListener('pointerdown', (event) => {
          dock.startDrag(event, { panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' } });
        });

        dragTo(handle, [300, 200]);

        expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w1{>(plano nuevo*)}');
      });
    });

    it('`dispose` retira los marcos y destruye el contenido de sus paneles', () => {
      const { dock, container, content } = setup({ layout: withWindow() });
      const plano = content('plano');

      dock.dispose();

      expect(container.querySelector('.dock-window')).toBeNull();
      expect(plano.dispose).toHaveBeenCalledTimes(1);
    });
  });

  describe('dispose', () => {
    it('desmonta el elemento y se puede llamar dos veces', () => {
      const container = createContainer();
      const dock = createDock(container);

      dock.dispose();
      dock.dispose();

      expect(container.childElementCount).toBe(0);
    });

    it('destruye el contenido de los paneles y las cabeceras', () => {
      const disposeHeader = vi.fn();
      const { dock, content } = setup({
        header: 'propia',
        headers: { propia: () => ({ element: document.createElement('div'), dispose: disposeHeader }) },
      });
      const mapa = content('mapa');

      dock.dispose();

      expect(mapa.dispose).toHaveBeenCalledOnce();
      // Una cabecera por grupo.
      expect(disposeHeader).toHaveBeenCalledTimes(2);
    });

    it('destruye también el bus del dock', async () => {
      const dock = createDock(createContainer());

      dock.dispose();

      await expect(dock.bus.request('map:pick')).rejects.toMatchObject({ code: 'disposed' });
    });

    it('deja de observar tamaños', () => {
      const observer = fakeResizeObserver();
      const { dock } = setup();

      dock.dispose();

      expect(observer().disconnected).toBe(true);
    });

    it('cancela el arrastre en curso', () => {
      const { dock } = setup();
      const before = dock.model.state;
      dragTo(tab(dock, 'mapa'), [550, 300], { drop: false });

      dock.dispose();
      pointer(document.body, 'pointerup', { clientX: 550, clientY: 300 });

      expect(dock.model.state).toBe(before);
      expect(dock.startDrag(new PointerEvent('pointerdown', { pointerId: 1 }), { panelId: 'mapa' })).toBe(false);
    });

    it('después, los cambios del modelo ya no se pintan', () => {
      const { dock, texto } = setup();
      dock.dispose();
      texto.mockClear();

      dock.model.dispatch({ type: 'setActivePanel', panelId: 'lista' });

      expect(texto).not.toHaveBeenCalled();
    });
  });
});

describe('createDock con un grupo maximizado', () => {
  /**
   * El layout de dos grupos y, flotando encima, la ventana `w1` con el grupo
   * `flota` y el panel `plano`.
   *
   * @returns {LayoutInput}
   */
  const withWindow = () => ({
    ...twoGroups(),
    windows: [
      {
        id: 'w1',
        x: 100,
        y: 50,
        width: 400,
        height: 300,
        root: { type: 'group', id: 'flota', panels: [{ id: 'plano', component: 'texto', title: 'Plano' }] },
      },
    ],
  });

  /**
   * @param {Dock} dock
   * @param {string} name
   */
  const marked = (dock, name) => dock.element.classList.contains(name);

  it('`maximizeGroup` deja el grupo solo, con todo el dock, y su contenido con él', () => {
    fakeHeaderHeight(() => 32);
    const { dock, content } = setup();

    dock.maximizeGroup('der');

    expect(box(cell(dock, 'der'))).toEqual([0, 0, 800, 600]);
    expect(box(panel(dock, 'camara'))).toEqual([0, 32, 800, 568]);
    expect(content('camara').layout).toHaveBeenLastCalledWith(800, 568);
    expect(visible(dock)).toEqual(['camara']);
    expect(content('mapa').setVisible).toHaveBeenLastCalledWith(false);
    expect(cell(dock, 'izq').classList.contains('dock-grid-cell-hidden')).toBe(true);
    expect(dock.element.querySelector('.dock-sash')).toBeNull();
    expect(marked(dock, 'dock-maximized')).toBe(true);
    expect(dock.maximizedGroup?.id).toBe('der');
    expect(dock.activeGroup?.id).toBe('der');
  });

  it('`restoreGroup` lo devuelve a su sitio, y los demás vuelven a verse', () => {
    const { dock, content } = setup();
    dock.maximizeGroup('der');

    dock.restoreGroup();

    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 300, 600]);
    expect(box(cell(dock, 'der'))).toEqual([300, 0, 500, 600]);
    expect(box(panel(dock, 'camara'))).toEqual([300, 0, 500, 600]);
    expect(visible(dock)).toEqual(['mapa', 'camara']);
    expect(content('mapa').setVisible).toHaveBeenLastCalledWith(true);
    expect(dock.element.querySelectorAll('.dock-sash')).toHaveLength(1);
    expect(marked(dock, 'dock-maximized')).toBe(false);
    expect(dock.maximizedGroup).toBeUndefined();
    // El foco se queda donde estaba.
    expect(dock.activeGroup?.id).toBe('der');
  });

  it('no vuelve a crear el contenido de ningún panel', () => {
    const { dock, content, texto } = setup();
    const elements = ['mapa', 'camara'].map((id) => panel(dock, id));
    texto.mockClear();

    dock.maximizeGroup('izq');
    dock.restoreGroup();

    expect(texto).not.toHaveBeenCalled();
    expect(['mapa', 'camara'].map((id) => panel(dock, id))).toEqual(elements);
    expect(content('mapa').dispose).not.toHaveBeenCalled();
    expect(content('camara').dispose).not.toHaveBeenCalled();
  });

  it('el layout no cambia: al guardarlo solo se añade qué grupo está maximizado', () => {
    const { dock } = setup();
    const before = dock.toJSON();

    dock.maximizeGroup('izq');

    expect(dock.toJSON()).toEqual({ ...before, activeGroupId: 'izq', maximizedGroupId: 'izq' });

    dock.restoreGroup();

    expect(dock.toJSON()).toEqual({ ...before, activeGroupId: 'izq' });
  });

  it('`restoreGroup` sin grupo maximizado no hace nada', () => {
    const { dock } = setup();
    const changes = vi.fn();
    dock.onDidLayoutChange(changes);

    dock.restoreGroup();

    expect(changes).not.toHaveBeenCalled();
  });

  it('`maximizeGroup` lanza si el grupo no existe, y no cambia nada', () => {
    const { dock } = setup();

    expect(() => dock.maximizeGroup('no-existe')).toThrow(LayoutError);
    expect(dock.maximizedGroup).toBeUndefined();
    expect(marked(dock, 'dock-maximized')).toBe(false);
  });

  it('avisa del cambio de layout y, si el foco pasa a otro grupo, del panel activo', () => {
    const { dock } = setup();
    const changes = vi.fn();
    const active = vi.fn();
    dock.onDidLayoutChange(changes);
    dock.onDidActivePanelChange(active);

    dock.maximizeGroup('der');

    expect(changes).toHaveBeenCalledTimes(1);
    expect(active).toHaveBeenCalledTimes(1);
    expect(active.mock.calls[0][0].panel.id).toBe('camara');

    dock.restoreGroup();

    expect(changes).toHaveBeenCalledTimes(2);
    expect(active).toHaveBeenCalledTimes(1);
  });

  it('deja de estar maximizado cuando el foco pasa a otro grupo', () => {
    const { dock } = setup();
    dock.maximizeGroup('der');

    dock.setActivePanel('lista');

    expect(dock.maximizedGroup).toBeUndefined();
    expect(marked(dock, 'dock-maximized')).toBe(false);
    expect(visible(dock).sort()).toEqual(['camara', 'lista']);
    expect(box(cell(dock, 'der'))).toEqual([300, 0, 500, 600]);
  });

  it('sigue maximizado al cambiar de pestaña dentro de él y al añadirle un panel', () => {
    const { dock } = setup();
    dock.maximizeGroup('izq');

    pointer(tab(dock, 'lista'), 'pointerdown');
    pointer(document.body, 'pointerup');
    dock.addPanel({ id: 'nuevo', component: 'texto' });

    expect(dock.maximizedGroup?.id).toBe('izq');
    expect(visible(dock)).toEqual(['nuevo']);
    expect(box(panel(dock, 'nuevo'))).toEqual([0, 0, 800, 600]);
  });

  it('sigue el tamaño del dock', () => {
    const { dock } = setup();
    dock.maximizeGroup('der');

    dock.layout(1000, 700);

    expect(box(cell(dock, 'der'))).toEqual([0, 0, 1000, 700]);
    expect(box(panel(dock, 'camara'))).toEqual([0, 0, 1000, 700]);
  });

  it('un layout que se carga con un grupo maximizado se pinta así desde el principio', () => {
    const { dock } = setup({ layout: { ...twoGroups(), maximizedGroupId: 'der' }, size: null });

    expect(marked(dock, 'dock-maximized')).toBe(true);
    expect(dock.maximizedGroup?.id).toBe('der');

    dock.layout(800, 600);

    expect(box(cell(dock, 'der'))).toEqual([0, 0, 800, 600]);
    expect(visible(dock)).toEqual(['camara']);
  });

  it('`fromJSON` con un layout sin grupo maximizado lo restaura', () => {
    const { dock } = setup();
    const saved = dock.toJSON();
    dock.maximizeGroup('der');

    dock.fromJSON(saved);

    expect(dock.maximizedGroup).toBeUndefined();
    expect(marked(dock, 'dock-maximized')).toBe(false);
    expect(visible(dock)).toEqual(['mapa', 'camara']);
  });

  it('quitar el grupo maximizado deja a la vista los demás', () => {
    const { dock } = setup();
    dock.maximizeGroup('der');

    dock.removeGroup('der');

    expect(dock.maximizedGroup).toBeUndefined();
    expect(marked(dock, 'dock-maximized')).toBe(false);
    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
    expect(visible(dock)).toEqual(['mapa']);
  });

  describe('y ventanas', () => {
    /**
     * @param {Dock} dock
     * @param {string} windowId
     */
    const frame = (dock, windowId) => find(dock, `.dock-window[data-window-id="${windowId}"]`);

    it('el grupo de una ventana ocupa todo el dock, y el layout principal se oculta', () => {
      fakeHeaderHeight(() => 32);
      const { dock } = setup({ layout: withWindow() });

      dock.maximizeGroup('flota');

      expect(box(frame(dock, 'w1'))).toEqual([0, 0, 800, 600]);
      expect(frame(dock, 'w1').classList.contains('dock-window-maximized')).toBe(true);
      expect(box(cell(dock, 'flota'))).toEqual([0, 0, 800, 600]);
      expect(box(panel(dock, 'plano'))).toEqual([0, 32, 800, 568]);
      // El contenido sigue por encima de su marco.
      expect(panel(dock, 'plano').style.zIndex).toBe('11');
      expect(visible(dock)).toEqual(['plano']);
      expect(cell(dock, 'izq').classList.contains('dock-grid-cell-hidden')).toBe(true);
      expect(cell(dock, 'der').classList.contains('dock-grid-cell-hidden')).toBe(true);
      expect(marked(dock, 'dock-maximized')).toBe(true);
    });

    it('al restaurarlo, la ventana vuelve a su sitio con las medidas que tenía', () => {
      const { dock } = setup({ layout: withWindow() });
      dock.maximizeGroup('flota');

      dock.restoreGroup();

      expect(box(frame(dock, 'w1'))).toEqual([100, 50, 400, 300]);
      expect(frame(dock, 'w1').classList.contains('dock-window-maximized')).toBe(false);
      expect(box(panel(dock, 'plano'))).toEqual([100, 50, 400, 300]);
      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
      expect(visible(dock)).toEqual(['mapa', 'camara', 'plano']);
    });

    it('un grupo del layout principal tapa también las ventanas', () => {
      const { dock, content } = setup({ layout: withWindow() });

      dock.maximizeGroup('izq');

      expect(frame(dock, 'w1').classList.contains('dock-window-hidden')).toBe(true);
      expect(visible(dock)).toEqual(['mapa']);
      expect(content('plano').setVisible).toHaveBeenLastCalledWith(false);

      dock.restoreGroup();

      expect(frame(dock, 'w1').classList.contains('dock-window-hidden')).toBe(false);
      expect(visible(dock)).toEqual(['mapa', 'camara', 'plano']);
      expect(box(panel(dock, 'plano'))).toEqual([100, 50, 400, 300]);
    });

    it('sacar el grupo maximizado a una ventana lo deja flotando, ya sin maximizar', () => {
      const { dock } = setup();
      dock.maximizeGroup('der');

      dock.moveGroup('der', { position: 'window', bounds: { x: 20, y: 30, width: 300, height: 200 } });

      const [created] = dock.windows;
      expect(dock.maximizedGroup).toBeUndefined();
      expect(box(frame(dock, created.id))).toEqual([20, 30, 300, 200]);
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
    });
  });

  describe('y arrastrar y soltar', () => {
    it('soltar una de sus pestañas en un lado le abre un hueco, y el layout vuelve a verse entero', () => {
      const { dock } = setup();
      dock.maximizeGroup('izq');

      dragTo(tab(dock, 'lista'), [780, 300]);

      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(lista*) (camara*)]');
      expect(dock.maximizedGroup).toBeUndefined();
      expect(visible(dock).sort()).toEqual(['camara', 'lista', 'mapa']);
    });

    it('mientras se arrastra, el destino se enseña donde quedará con el layout entero', () => {
      const { dock } = setup();
      dock.maximizeGroup('izq');

      dragTo(tab(dock, 'lista'), [780, 300], { drop: false });

      // La mitad derecha del hueco de `izq`, que mide 300 de ancho.
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([150, 0, 150, 600]);
      expect(dock.maximizedGroup?.id).toBe('izq');

      pointer(document.body, 'pointerup', { clientX: 780, clientY: 300 });
    });

    it('cambiar el orden de sus pestañas no lo restaura', () => {
      const { dock } = setup();
      dock.maximizeGroup('izq');

      dock.movePanel('lista', { index: 0 });

      expect(sketch(dock.model.state)).toBe('H[>>(lista* mapa) (camara*)]');
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
    });

    it('los grupos ocultos no son destino: solo lo es el que se ve', () => {
      const { dock } = setup();
      dock.maximizeGroup('izq');
      const handle = document.createElement('button');
      document.body.appendChild(handle);
      handle.addEventListener('pointerdown', (event) => {
        dock.startDrag(event, { panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' } });
      });

      // En el layout entero, ese punto es del grupo `der`.
      dragTo(handle, [550, 300]);

      expect(sketch(dock.model.state)).toBe('H[>>(mapa lista nuevo*) (camara*)]');
      expect(dock.maximizedGroup?.id).toBe('izq');
    });
  });
});

/**
 * @param {HTMLElement} target
 * @param {string} key
 * @param {KeyboardEventInit} [init] Por ejemplo, un modificador.
 */
function keydown(target, key, init = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('createDock y el teclado', () => {
  describe('pestañas', () => {
    it('la pestaña a la vista apunta al contenido de su panel; ninguna, a uno que aún no existe', () => {
      const { dock } = setup();

      expect(tab(dock, 'mapa').getAttribute('aria-controls')).toBe(panel(dock, 'mapa').id);
      expect(panel(dock, 'mapa').getAttribute('role')).toBe('tabpanel');
      expect(panel(dock, 'mapa').getAttribute('aria-label')).toBe('Mapa');

      // El contenido de `lista` no se crea hasta que se ve.
      const id = dock.contentId('lista');
      expect(tab(dock, 'lista').hasAttribute('aria-controls')).toBe(false);
      expect(document.getElementById(id)).toBeNull();

      dock.setActivePanel('lista');

      expect(panel(dock, 'lista').id).toBe(id);
      expect(tab(dock, 'lista').getAttribute('aria-controls')).toBe(id);
      expect(tab(dock, 'mapa').hasAttribute('aria-controls')).toBe(false);
      for (const element of dock.element.querySelectorAll('[aria-controls]')) {
        expect(document.getElementById(element.getAttribute('aria-controls') ?? '')).not.toBeNull();
      }
    });

    it('los ids no se repiten entre paneles ni entre docks, y no llevan espacios', () => {
      const { dock } = setup();
      const { dock: other } = setup();
      dock.addPanel({ id: 'con espacios', component: 'texto' });

      const ids = ['mapa', 'lista', 'camara', 'con espacios'].map(dock.contentId);
      ids.push(other.contentId('mapa'));

      expect(new Set(ids).size).toBe(5);
      for (const id of ids) expect(id).toMatch(/^\S+$/);
      expect(panel(dock, 'con espacios').id).toBe(ids[3]);
    });

    it('el id del contenido no cambia al mover el panel a otro grupo', () => {
      const { dock } = setup();
      dock.setActivePanel('lista');
      const id = panel(dock, 'lista').id;

      dock.movePanel('lista', { groupId: 'der' });

      expect(panel(dock, 'lista').id).toBe(id);
      expect(tab(dock, 'lista').getAttribute('aria-controls')).toBe(id);
    });

    it('un panel que se cierra y vuelve con el mismo id sigue enlazado con su pestaña', () => {
      const { dock } = setup();

      dock.removePanel('lista');
      dock.addPanel({ id: 'lista', component: 'texto' }, { groupId: 'izq' });

      expect(tab(dock, 'lista').getAttribute('aria-controls')).toBe(panel(dock, 'lista').id);
      expect(panel(dock, 'lista').id).toBe(dock.contentId('lista'));
    });

    it('con un layout cargado, los paneles que siguen conservan su id', () => {
      const { dock } = setup();
      const id = panel(dock, 'mapa').id;

      dock.fromJSON(dock.toJSON());

      expect(panel(dock, 'mapa').id).toBe(id);
      expect(tab(dock, 'mapa').getAttribute('aria-controls')).toBe(id);
    });

    it('las flechas llevan el foco por la tira sin cambiar el panel a la vista', () => {
      const { dock } = setup();
      tab(dock, 'mapa').focus();

      keydown(tab(dock, 'mapa'), 'ArrowRight');

      expect(document.activeElement).toBe(tab(dock, 'lista'));
      expect(visible(dock).sort()).toEqual(['camara', 'mapa']);
    });

    it('Supr cierra el panel y deja el foco en la pestaña que queda', () => {
      const { dock } = setup();
      tab(dock, 'mapa').focus();

      keydown(tab(dock, 'mapa'), 'Delete');

      expect(sketch(dock.model.state)).toBe('H[>(lista*) (camara*)]');
      expect(document.activeElement).toBe(tab(dock, 'lista'));
    });

    it('Supr en la única pestaña de un grupo deja el foco en la del grupo que lo recibe', () => {
      const { dock } = setup();
      tab(dock, 'camara').focus();
      expect(dock.activeGroup?.id).toBe('der');

      keydown(tab(dock, 'camara'), 'Delete');

      expect(sketch(dock.model.state)).toBe('>(mapa* lista)');
      expect(document.activeElement).toBe(tab(dock, 'mapa'));
    });

    it('Supr en la última pestaña del dock deja el foco en su raíz, no en `body`', () => {
      const { dock } = setup();
      dock.removeGroup('izq');
      expect(dock.element.hasAttribute('tabindex')).toBe(false);
      tab(dock, 'camara').focus();

      keydown(tab(dock, 'camara'), 'Delete');

      expect(dock.panels).toEqual([]);
      expect(document.activeElement).toBe(dock.element);
      // Recibe el foco, pero el tabulador no para en ella.
      expect(dock.element.tabIndex).toBe(-1);
    });

    it('ese foco no entra en un dock que esté dentro de un panel', () => {
      /** @type {Dock | undefined} */
      let inner;
      const { dock } = setup({
        layout: {
          version: 1,
          root: {
            type: 'branch',
            orientation: 'horizontal',
            children: [
              { type: 'group', id: 'izq', header: 'none', panels: [{ id: 'anidado', component: 'anidado' }] },
              { type: 'group', id: 'der', panels: [{ id: 'camara', component: 'texto' }] },
            ],
          },
        },
        components: {
          anidado: () => {
            const element = document.createElement('div');
            inner = createDock(element, {
              layout: { version: 1, root: { type: 'group', id: 'dentro', panels: [{ id: 'interior' }] } },
            });
            docks.push(inner);
            return { element };
          },
        },
      });
      if (!inner) throw new Error('No se ha creado el dock de dentro');
      inner.layout(300, 600);
      tab(dock, 'camara').focus();

      keydown(tab(dock, 'camara'), 'Delete');

      // El grupo que recibe el foco no tiene pestañas: la única que hay a la
      // vista es la del dock de dentro, y no es de este. Se lo queda el
      // contenido del panel, que sí lo es.
      expect(dock.activeGroup?.id).toBe('izq');
      expect(tab(inner, 'interior').classList.contains('dock-tab-active')).toBe(true);
      expect(document.activeElement).toBe(panel(dock, 'anidado'));
    });
  });
});

describe('createDock y el teclado: sashes', () => {
  /** `twoGroups` con una ventana de dos grupos. @returns {LayoutInput} */
  const withWindow = () => ({
    ...twoGroups(),
    windows: [
      {
        id: 'w',
        x: 40,
        y: 40,
        width: 400,
        height: 300,
        root: {
          type: 'branch',
          orientation: 'horizontal',
          children: [
            { type: 'group', id: 'w1', panels: [{ id: 'p1', component: 'texto' }] },
            { type: 'group', id: 'w2', panels: [{ id: 'p2', component: 'texto' }] },
          ],
        },
      },
    ],
  });

  it('los sashes llevan el texto de `labels.resize`', () => {
    const { dock } = setup();
    const { dock: english } = setup({ labels: { resize: 'Resize' } });

    expect(dock.labels).toEqual({ close: 'Cerrar', resize: 'Cambiar tamaño', tabs: 'Pestañas', window: 'Ventana' });
    expect(find(dock, '.dock-sash').getAttribute('aria-label')).toBe('Cambiar tamaño');
    expect(english.labels).toEqual({ close: 'Cerrar', resize: 'Resize', tabs: 'Pestañas', window: 'Ventana' });
    expect(find(english, '.dock-sash').getAttribute('aria-label')).toBe('Resize');
  });

  it('también los de dentro de una ventana', () => {
    const { dock } = setup({ layout: withWindow(), labels: { resize: 'Resize' } });

    expect(find(dock, '.dock-window .dock-sash').getAttribute('aria-label')).toBe('Resize');
  });

  it('una ventana que flota es un grupo con el nombre de `labels.window`', () => {
    const { dock } = setup({ layout: withWindow() });
    const { dock: english } = setup({ layout: withWindow(), labels: { window: 'Window' } });

    expect(find(dock, '.dock-window').getAttribute('role')).toBe('group');
    expect(find(dock, '.dock-window').getAttribute('aria-label')).toBe('Ventana');
    expect(find(english, '.dock-window').getAttribute('aria-label')).toBe('Window');
  });

  it('el contenido de un grupo sin pestañas no es el panel de ninguna: es un grupo con nombre', () => {
    const { dock } = setup();

    expect(panel(dock, 'camara').getAttribute('role')).toBe('tabpanel');

    dock.updateGroup('der', { header: 'none' });

    expect(panel(dock, 'camara').getAttribute('role')).toBe('group');
    expect(panel(dock, 'camara').getAttribute('aria-label')).toBe('Cámara 1');

    dock.updateGroup('der', { header: undefined });

    expect(panel(dock, 'camara').getAttribute('role')).toBe('tabpanel');
  });

  it('con una cabecera propia que no deja elegir entre paneles, tampoco', () => {
    const { dock } = setup({
      headers: { titulo: () => ({ element: document.createElement('div'), swap: true }) },
    });

    dock.updateGroup('der', { header: 'titulo' });

    expect(panel(dock, 'camara').getAttribute('role')).toBe('group');
  });

  it('las flechas sobre un sash cambian el tamaño de los grupos y recolocan su contenido', () => {
    const { dock } = setup();
    const sash = find(dock, '.dock-sash');
    expect(sash.tabIndex).toBe(0);

    keydown(sash, 'ArrowRight');

    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 316, 600]);
    expect(box(panel(dock, 'camara'))[0]).toBe(316);
  });

  it('el sash de una ventana reparte los grupos de esa ventana', () => {
    const { dock } = setup({ layout: withWindow() });

    keydown(find(dock, '.dock-window .dock-sash'), 'ArrowLeft');

    expect(box(cell(dock, 'w1'))).toEqual([0, 0, 184, 300]);
    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 300, 600]);
  });

  it('con el dock bloqueado, los sashes no reciben el foco', () => {
    const { dock } = setup({ layout: withWindow(), locked: true });
    const sashes = [find(dock, '.dock-grid > .dock-sash'), find(dock, '.dock-window .dock-sash')];

    expect(sashes.map((sash) => sash.hasAttribute('tabindex'))).toEqual([false, false]);

    dock.locked = false;

    expect(sashes.map((sash) => sash.tabIndex)).toEqual([0, 0]);
  });
});

describe('createDock: mover sin el puntero', () => {
  /**
   * Dock con un plugin que solo se queda con su contexto.
   *
   * @param {Parameters<typeof setup>[0]} [options]
   */
  function withContext(options = {}) {
    /** @type {PluginContext | undefined} */
    let context;
    const result = setup({ ...options, plugins: [(received) => void (context = received)] });
    if (!context) throw new Error('El plugin no ha recibido su contexto');
    return { ...result, context };
  }

  describe('resolveDrop', () => {
    it('da el comando con el que un panel iría a ese destino, sin despacharlo', () => {
      const { dock, context } = withContext();

      const command = context.resolveDrop({ panelId: 'lista' }, { groupId: 'der', index: 0 });

      expect(command).toEqual({ type: 'movePanel', panelId: 'lista', target: { groupId: 'der', index: 0 } });
      expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)]');
    });

    it('vale para un grupo y para un panel nuevo', () => {
      const { context } = withContext();

      expect(context.resolveDrop({ groupId: 'der' }, { position: 'left' })).toEqual({
        type: 'moveGroup',
        groupId: 'der',
        target: { position: 'left' },
      });
      expect(context.resolveDrop({ panel: { id: 'nuevo' } }, { groupId: 'izq' })).toEqual({
        type: 'addPanel',
        panel: { id: 'nuevo' },
        target: { groupId: 'izq' },
      });
    });

    it('sin destino, es el grupo que tiene el foco', () => {
      const { context } = withContext();

      expect(context.resolveDrop({ panelId: 'camara' })).toEqual({ type: 'movePanel', panelId: 'camara', target: {} });
    });

    it('en el centro de un grupo que intercambia en lugar de apilar, es un intercambio', () => {
      const { dock, context } = withContext();
      dock.updateGroup('der', { header: 'none' });

      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toEqual({
        type: 'swapPanels',
        panelId: 'lista',
        withPanelId: 'camara',
      });
      expect(context.resolveDrop({ groupId: 'izq' }, { groupId: 'der' })).toEqual({
        type: 'swapGroups',
        groupId: 'izq',
        withGroupId: 'der',
      });
      // A sus lados se sigue pudiendo dejar algo.
      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der', position: 'top' })?.type).toBe('movePanel');
      // Un panel nuevo no tiene con qué intercambiarse.
      expect(context.resolveDrop({ panel: { id: 'nuevo' } }, { groupId: 'der' })).toBeUndefined();
    });

    it('`canDrop` tiene la última palabra', () => {
      const canDrop = vi.fn((/** @type {import('../dnd/drag-controller.js').DropCandidate} */ candidate) => {
        return candidate.command.type !== 'movePanel';
      });
      const { context } = withContext({ canDrop });

      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toBeUndefined();
      expect(canDrop).toHaveBeenCalledWith({
        source: { panelId: 'lista' },
        command: { type: 'movePanel', panelId: 'lista', target: { groupId: 'der' } },
      });
      expect(context.resolveDrop({ groupId: 'izq' }, { groupId: 'der' })?.type).toBe('moveGroup');
    });

    it('si `canDrop` falla, no se puede, y el error va a `onError`', () => {
      const error = new Error('canDrop roto');
      const { context, onError } = withContext({
        canDrop: () => {
          throw error;
        },
      });

      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toBeUndefined();
      expect(onError).toHaveBeenCalledWith(error);
    });

    it('no hay comando para lo que no está en el layout ni para un destino que no vale', () => {
      const { context } = withContext();

      expect(context.resolveDrop({ panelId: 'fantasma' }, { groupId: 'der' })).toBeUndefined();
      expect(context.resolveDrop({ groupId: 'fantasma' }, { groupId: 'der' })).toBeUndefined();
      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'fantasma' })).toBeUndefined();
      // Un panel nuevo con un id que ya está en el layout.
      expect(context.resolveDrop({ panel: { id: 'mapa' } }, { groupId: 'der' })).toBeUndefined();
    });

    it('con `dragAndDrop` en false no se mueve nada, tampoco así', () => {
      const { dock, context } = withContext();

      dock.dragAndDrop = false;
      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toBeUndefined();

      dock.dragAndDrop = true;
      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toBeDefined();
    });

    it('no hace falta que el dock tenga tamaño', () => {
      const { context } = withContext({ size: null });

      expect(context.resolveDrop({ panelId: 'lista' }, { groupId: 'der' })).toBeDefined();
    });
  });

  describe('rectOf', () => {
    it('da el hueco de un grupo, en píxeles desde la esquina del dock', () => {
      const { context } = withContext();

      expect(context.rectOf('izq')).toEqual({ x: 0, y: 0, width: 300, height: 600 });
      expect(context.rectOf('der')).toEqual({ x: 300, y: 0, width: 500, height: 600 });
    });

    it('sigue a los cambios del layout y del tamaño', () => {
      const { dock, context } = withContext();

      dock.layout(400, 300);
      expect(context.rectOf('der')).toEqual({ x: 150, y: 0, width: 250, height: 300 });

      dock.removeGroup('izq');
      expect(context.rectOf('der')).toEqual({ x: 0, y: 0, width: 400, height: 300 });
      expect(context.rectOf('izq')).toBeUndefined();
    });

    it('el de un grupo que está en una ventana cuenta desde la esquina del dock', () => {
      const { dock, context } = withContext();

      dock.moveGroup('der', { position: 'window', bounds: { x: 100, y: 50, width: 400, height: 300 } });

      expect(context.rectOf('der')).toEqual({ x: 100, y: 50, width: 400, height: 300 });
      expect(context.rectOf('izq')).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    });

    it('con un grupo maximizado, solo él tiene hueco: el dock entero', () => {
      const { dock, context } = withContext();

      dock.maximizeGroup('der');

      expect(context.rectOf('der')).toEqual({ x: 0, y: 0, width: 800, height: 600 });
      expect(context.rectOf('izq')).toBeUndefined();
    });

    it('mientras el dock no tiene tamaño, ninguno tiene hueco', () => {
      const { context } = withContext({ size: null });

      expect(context.rectOf('izq')).toBeUndefined();
    });

    it('no hay hueco para un grupo que no existe', () => {
      const { context } = withContext();

      expect(context.rectOf('fantasma')).toBeUndefined();
    });
  });
});

describe('createDock: una ventana pintada fuera del dock', () => {
  /**
   * Dock con `camara` en una ventana de 400 × 300 en (100, 50), que un plugin
   * pinta en otro sitio: por defecto, en otro documento y con 500 × 400.
   *
   * @param {Parameters<typeof setup>[0] & { hostSize?: [number, number] | null, hostDocument?: Document }} [options]
   *   Con `hostSize: null`, ese sitio aún no tiene tamaño. `hostDocument` es
   *   el documento en el que está: por defecto, uno nuevo, sin ventana.
   */
  function hosting({ hostSize = [500, 400], hostDocument, ...options } = {}) {
    /** @type {PluginContext | undefined} */
    let received;
    const result = setup({
      ...options,
      plugins: [...(options.plugins ?? []), (context) => void (received = context)],
    });
    if (!received) throw new Error('El plugin no ha recibido su contexto');
    const context = received;

    const { dock } = result;
    dock.moveGroup('der', { position: 'window', bounds: { x: 100, y: 50, width: 400, height: 300 } });
    const windowId = dock.windows[0].id;

    const otherDocument = hostDocument ?? document.implementation.createHTMLDocument('popout');
    const host = createContainer(otherDocument);
    const hosted = context.hostWindow(windowId, host);
    if (hostSize) hosted.layout(hostSize[0], hostSize[1]);

    /**
     * Elemento de dentro de la raíz de la ventana.
     *
     * @param {string} selector
     */
    const inside = (selector) => {
      const element = hosted.element.querySelector(selector);
      if (!element) throw new Error(`No hay ningún elemento "${selector}" en la raíz de la ventana`);
      return /** @type {HTMLElement} */ (element);
    };
    return { ...result, context, windowId, otherDocument, host, hosted, inside };
  }

  describe('hostWindow', () => {
    it('crea dentro del sitio una raíz con las clases de la del dock y `dock-popout`', () => {
      const { hosted, host, otherDocument } = hosting({ className: 'tema-oscuro' });

      expect(hosted.element.parentElement).toBe(host);
      expect(hosted.element.ownerDocument).toBe(otherDocument);
      expect(hosted.element.className).toBe('dock-root tema-oscuro dock-popout');
      expect([...hosted.element.children].map((child) => child.className)).toEqual([
        'dock-window dock-window-active',
        'dock-panels',
      ]);
    });

    it('la ventana, con su cabecera, deja de flotar sobre el dock y se pinta ahí', () => {
      const { dock, inside, otherDocument } = hosting();

      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(inside('.dock-tab[data-panel-id="camara"]').ownerDocument).toBe(otherDocument);
      expect(box(inside('.dock-window'))).toEqual([0, 0, 500, 400]);
      // El layout principal no cambia.
      expect(box(cell(dock, 'izq'))).toEqual([0, 0, 800, 600]);
    });

    it('el contenido de sus paneles pasa a su raíz sin crearse de nuevo', () => {
      const { dock, inside, texto, content, otherDocument } = hosting();

      expect(visible(dock)).toEqual(['mapa']);
      expect(inside('.dock-panels > .dock-panel').firstElementChild).toBe(content('camara').element);
      expect(content('camara').element.ownerDocument).toBe(otherDocument);
      expect(box(inside('.dock-panel'))).toEqual([0, 0, 500, 400]);
      expect(content('camara').layout).toHaveBeenLastCalledWith(500, 400);
      expect(texto.mock.calls.filter(([{ panel: created }]) => created.id === 'camara')).toHaveLength(1);
      expect(content('camara').dispose).not.toHaveBeenCalled();
    });

    it('la pestaña sigue apuntando a su contenido, que está en el mismo documento', () => {
      const { inside, otherDocument } = hosting();

      const id = inside('.dock-tab[data-panel-id="camara"]').getAttribute('aria-controls') ?? '';

      expect(otherDocument.getElementById(id)).toBe(inside('.dock-panel'));
    });

    it('avisa al renderer de que su contenido está en otro documento', () => {
      const setDocument = vi.fn();
      const { otherDocument } = hosting({
        components: { texto: () => ({ element: document.createElement('div'), setDocument }) },
      });

      expect(setDocument).toHaveBeenCalledExactlyOnceWith(otherDocument);
    });

    it('el contenido deja sitio a la cabecera de su grupo', () => {
      fakeHeaderHeight(() => 30);

      const { inside } = hosting();

      expect(box(inside('.dock-panel'))).toEqual([0, 30, 500, 370]);
    });

    it('`layout` da el tamaño de la raíz, hacia abajo', () => {
      const { hosted, inside } = hosting({ hostSize: null });

      expect(inside('.dock-window').style.width).toBe('');

      hosted.layout(640.8, 480.3);

      expect(box(inside('.dock-window'))).toEqual([0, 0, 640, 480]);
      expect(box(inside('.dock-panel'))).toEqual([0, 0, 640, 480]);
    });

    it('vale aunque el dock aún no tenga tamaño', () => {
      const { inside, content } = hosting({ size: null });

      expect(box(inside('.dock-panel'))).toEqual([0, 0, 500, 400]);
      expect(content('camara').setVisible).toHaveBeenLastCalledWith(true);
    });

    it('donde hay `ResizeObserver`, sigue por su cuenta el tamaño de su raíz y de sus cabeceras', () => {
      fakeResizeObserver();
      let header = 0;
      fakeHeaderHeight(() => header);

      const { hosted, inside } = hosting({ hostSize: null, hostDocument: document });
      const [main, own] = FakeResizeObserver.instances;
      const body = inside('.dock-group-body');

      expect(FakeResizeObserver.instances).toHaveLength(2);
      expect([...own.targets]).toEqual([body, hosted.element]);
      expect(main.targets.has(body)).toBe(false);

      own.notify([hosted.element, 640.6, 480.2]);
      expect(box(inside('.dock-window'))).toEqual([0, 0, 640, 480]);

      header = 24;
      own.notify([body, 640, 456]);
      expect(box(inside('.dock-panel'))).toEqual([0, 24, 640, 456]);

      hosted.dispose();
      expect(own.disconnected).toBe(true);
      expect(main.disconnected).toBe(false);
    });

    it('lo que se pulsa en ella llega al dock', () => {
      const { dock, inside } = hosting();
      dock.movePanel('lista', { groupId: 'der' });
      dock.setActiveGroup('izq');

      pointer(inside('.dock-tab[data-panel-id="camara"]'), 'pointerdown');

      expect(dock.activePanel?.id).toBe('camara');
      expect(inside('.dock-window').classList.contains('dock-window-active')).toBe(true);
    });

    it('al cerrar con el teclado su última pestaña, el foco pasa a la del grupo activo del dock', () => {
      const { dock, inside } = hosting();
      const last = inside('.dock-tab[data-panel-id="camara"]');
      last.focus();

      keydown(last, 'Delete');

      expect(dock.windows).toEqual([]);
      expect(document.activeElement).toBe(tab(dock, 'mapa'));
    });

    it('y si en la ventana queda otro grupo, a la pestaña de ese', () => {
      // En jsdom solo recibe el foco lo que está en un documento con ventana.
      const frame = document.body.appendChild(document.createElement('iframe'));
      const hostDocument = /** @type {Document} */ (frame.contentDocument);
      const { dock, inside, otherDocument } = hosting({ hostDocument });
      dock.movePanel('lista', { groupId: 'der', position: 'right' });
      dock.setActivePanel('camara');
      const closing = inside('.dock-tab[data-panel-id="camara"]');
      closing.focus();

      keydown(closing, 'Delete');

      expect(otherDocument.activeElement).toBe(inside('.dock-tab[data-panel-id="lista"]'));
    });

    it('si la ventana desaparece, su raíz se queda vacía hasta que se libera', () => {
      const { dock, hosted, host, content } = hosting();

      dock.removePanel('camara');

      expect(content('camara').dispose).toHaveBeenCalledOnce();
      expect(hosted.element.querySelector('.dock-window, .dock-panel')).toBeNull();
      expect(hosted.element.parentElement).toBe(host);

      hosted.dispose();

      expect(host.childElementCount).toBe(0);
    });
  });

  describe('con un grupo maximizado', () => {
    it('el de la ventana ocupa su raíz, y el dock sigue a la vista', () => {
      const { dock, hosted, inside } = hosting();
      dock.movePanel('lista', { groupId: 'der', position: 'right' });

      dock.maximizeGroup('der');

      expect(hosted.element.classList.contains('dock-maximized')).toBe(true);
      expect(box(inside('.dock-grid-cell[data-group-id="der"]'))).toEqual([0, 0, 500, 400]);
      expect(box(inside('.dock-panel[data-panel-id="camara"]'))).toEqual([0, 0, 500, 400]);
      expect(inside('.dock-panel[data-panel-id="lista"]').classList.contains('dock-panel-hidden')).toBe(true);
      expect(dock.element.classList.contains('dock-maximized')).toBe(false);
      expect(visible(dock)).toEqual(['mapa']);
      expect(cell(dock, 'izq').classList.contains('dock-grid-cell-hidden')).toBe(false);

      dock.restoreGroup();

      expect(hosted.element.classList.contains('dock-maximized')).toBe(false);
      expect(inside('.dock-panel[data-panel-id="lista"]').classList.contains('dock-panel-hidden')).toBe(false);
    });

    it('el del dock no oculta la ventana', () => {
      const { dock, hosted, inside } = hosting();

      dock.maximizeGroup('izq');

      expect(dock.element.classList.contains('dock-maximized')).toBe(true);
      expect(hosted.element.classList.contains('dock-maximized')).toBe(false);
      expect(inside('.dock-window').classList.contains('dock-window-hidden')).toBe(false);
      expect(inside('.dock-panel').classList.contains('dock-panel-hidden')).toBe(false);
    });

    it('si la ventana se va fuera con su grupo maximizado, el dock deja de estarlo', () => {
      const { dock, context, hosted, windowId, otherDocument } = hosting();
      hosted.dispose();
      dock.maximizeGroup('der');
      expect(dock.element.classList.contains('dock-maximized')).toBe(true);
      expect(cell(dock, 'izq').classList.contains('dock-grid-cell-hidden')).toBe(true);

      const again = context.hostWindow(windowId, createContainer(otherDocument));

      expect(dock.element.classList.contains('dock-maximized')).toBe(false);
      expect(cell(dock, 'izq').classList.contains('dock-grid-cell-hidden')).toBe(false);
      expect(visible(dock)).toEqual(['mapa']);
      expect(again.element.classList.contains('dock-maximized')).toBe(true);

      again.dispose();

      expect(dock.element.classList.contains('dock-maximized')).toBe(true);
      expect(visible(dock)).toEqual(['camara']);
    });
  });

  describe('al liberarla', () => {
    it('la ventana vuelve a flotar sobre el dock, con el contenido de sus paneles', () => {
      const { dock, hosted, host, texto, content } = hosting();

      hosted.dispose();

      expect(host.childElementCount).toBe(0);
      expect(box(find(dock, '.dock-window'))).toEqual([100, 50, 400, 300]);
      expect(visible(dock)).toEqual(['mapa', 'camara']);
      expect(panel(dock, 'camara').firstElementChild).toBe(content('camara').element);
      expect(content('camara').element.ownerDocument).toBe(document);
      expect(box(panel(dock, 'camara'))).toEqual([100, 50, 400, 300]);
      expect(texto.mock.calls.filter(([{ panel: created }]) => created.id === 'camara')).toHaveLength(1);
    });

    it('también el contenido que no estaba a la vista', () => {
      const { dock, hosted, content } = hosting();
      dock.movePanel('lista', { groupId: 'der' });

      hosted.dispose();

      expect(content('camara').element.ownerDocument).toBe(document);
      expect(panel(dock, 'camara').classList.contains('dock-panel-hidden')).toBe(true);
      expect(visible(dock)).toEqual(['mapa', 'lista']);
    });

    it('avisa al renderer de que su contenido ha vuelto', () => {
      const setDocument = vi.fn();
      const { hosted, otherDocument } = hosting({
        components: { texto: () => ({ element: document.createElement('div'), setDocument }) },
      });

      hosted.dispose();

      expect(setDocument.mock.calls).toEqual([[otherDocument], [document]]);
    });

    it('hacerlo dos veces no tiene efecto', () => {
      const { dock, hosted } = hosting();

      hosted.dispose();
      hosted.dispose();

      expect(dock.element.querySelectorAll('.dock-window')).toHaveLength(1);
    });

    it('al desmontar el dock, la raíz se va con él', () => {
      const { dock, hosted, host, content } = hosting();

      dock.dispose();

      expect(host.childElementCount).toBe(0);
      expect(content('camara').dispose).toHaveBeenCalledOnce();
      expect(() => hosted.dispose()).not.toThrow();
    });
  });

  describe('decorateRoots', () => {
    it('se aplica a la raíz del dock y a la de cada ventana que se pinta fuera', () => {
      /** @type {HTMLElement[]} */
      const roots = [];
      const { dock, hosted } = hosting({
        plugins: [(context) => void context.decorateRoots((root) => void roots.push(root))],
      });

      expect(roots).toEqual([dock.element, hosted.element]);
    });

    it('también a las que ya estaban cuando llega', () => {
      const { dock, context, hosted } = hosting();
      const decorator = vi.fn();

      context.decorateRoots(decorator);

      expect(decorator.mock.calls).toEqual([[dock.element], [hosted.element]]);
    });

    it('lo que devuelve se libera cuando la raíz desaparece, y con el dock', () => {
      const { dock, context, hosted } = hosting();
      /** @type {Map<HTMLElement, import('vitest').Mock>} */
      const released = new Map();
      context.decorateRoots((root) => {
        const dispose = vi.fn();
        released.set(root, dispose);
        return { dispose };
      });

      hosted.dispose();

      expect(released.get(hosted.element)).toHaveBeenCalledOnce();
      expect(released.get(dock.element)).not.toHaveBeenCalled();

      dock.dispose();

      expect(released.get(dock.element)).toHaveBeenCalledOnce();
    });

    it('al retirar el decorador, se libera en todas', () => {
      const { context } = hosting();
      const dispose = vi.fn();

      context.decorateRoots(() => ({ dispose })).dispose();

      expect(dispose).toHaveBeenCalledTimes(2);
    });

    it('uno que falla avisa a `onError` y no impide pintar la ventana', () => {
      const error = new Error('decorador roto');
      const { onError, inside } = hosting({
        plugins: [
          (context) =>
            void context.decorateRoots(() => {
              throw error;
            }),
        ],
      });

      expect(onError).toHaveBeenCalledWith(error);
      expect(inside('.dock-panel')).toBeDefined();
    });
  });

  describe('rectOf', () => {
    it('el hueco de un grupo de la ventana cuenta desde la esquina de su raíz', () => {
      const { dock, context } = hosting();

      expect(context.rectOf('der')).toEqual({ x: 0, y: 0, width: 500, height: 400 });
      expect(context.rectOf('izq')).toEqual({ x: 0, y: 0, width: 800, height: 600 });

      dock.movePanel('lista', { groupId: 'der', position: 'bottom' });

      expect(context.rectOf('der')).toEqual({ x: 0, y: 0, width: 500, height: 200 });
    });

    it('mientras su raíz no tiene tamaño, no tiene hueco', () => {
      const { context } = hosting({ hostSize: null });

      expect(context.rectOf('der')).toBeUndefined();
    });
  });

  describe('arrastrar y soltar', () => {
    // En jsdom, dos raíces del mismo documento quedan en la esquina de la
    // página. La de la ventana, de 500 × 400, va por encima de la del dock.

    it('lo que se arrastra desde el dock se puede soltar en la ventana', () => {
      const { dock, inside } = hosting({ hostDocument: document });

      dragTo(tab(dock, 'lista'), [250, 200]);

      expect(sketch(dock.model.state)).toBe('(mapa*) w1{>(camara lista*)}');
      expect(inside('.dock-tab[data-panel-id="lista"]')).toBeDefined();
    });

    it('mientras tanto, el sitio y la etiqueta se enseñan en la raíz de la ventana', () => {
      const { dock, inside } = hosting({ hostDocument: document });

      dragTo(tab(dock, 'lista'), [250, 200], { drop: false });

      expect(box(inside('.dock-drop-overlay'))).toEqual([0, 0, 500, 400]);
      expect(inside('.dock-drag-ghost').textContent).toBe('Lista');
      expect(dock.element.querySelector('.dock-drop-overlay, .dock-drag-ghost')).toBeNull();
      // El puntero lo tiene la raíz en la que se pulsó.
      expect(dock.element.classList.contains('dock-dragging')).toBe(true);
    });

    it('lo que se arrastra desde la ventana se puede soltar en el dock', () => {
      const { dock, hosted, inside } = hosting({ hostDocument: document });
      dock.movePanel('lista', { groupId: 'der' });

      dragTo(inside('.dock-tab[data-panel-id="lista"]'), [700, 500], { drop: false });

      expect(hosted.element.classList.contains('dock-dragging')).toBe(true);
      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([400, 0, 400, 600]);

      pointer(document.body, 'pointerup', { clientX: 700, clientY: 500 });

      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(lista*)] w1{(camara*)}');
      expect(hosted.element.classList.contains('dock-dragging')).toBe(false);
    });

    it('en otra ventana del navegador, cuenta dónde se vio el puntero al entrar en su raíz', () => {
      const frame = document.body.appendChild(document.createElement('iframe'));
      const view = /** @type {Window} */ (frame.contentWindow);
      // Su página mide 600 × 500 y la ventana, lo mismo: a ojo, no tiene marco.
      for (const [name, value] of Object.entries({
        screenX: 2000,
        screenY: 100,
        innerWidth: 600,
        innerHeight: 500,
        outerWidth: 600,
        outerHeight: 500,
      })) {
        Object.defineProperty(view, name, { configurable: true, value });
      }
      const { dock, hosted } = hosting({ hostDocument: view.document });
      // Pero lo tiene: 40 px a la izquierda y 100 px arriba.
      hosted.element.dispatchEvent(
        new PointerEvent('pointerenter', { view, clientX: 10, clientY: 10, screenX: 2050, screenY: 210 }),
      );

      // Fuera de la página del dock, a 5 px del borde de arriba de la ventana.
      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 0, clientY: 0 });
      pointer(document.body, 'pointermove', { clientX: 3000, clientY: 300, screenX: 2290, screenY: 205, buttons: 1 });
      pointer(document.body, 'pointerup', { clientX: 3000, clientY: 300, screenX: 2290, screenY: 205 });

      expect(sketch(dock.model.state)).toBe('(mapa*) w1{V[>(lista*) (camara*)]}');
    });

    it('fuera de todas las ventanas decide quien se apunta con `outside`', () => {
      const { dock, context } = hosting();
      const inside = vi.fn();
      const outside = vi.fn(() => ({
        key: 'fuera',
        target: { position: /** @type {const} */ ('window'), bounds: { x: 30, y: 40, width: 300, height: 200 } },
      }));
      context.addDropResolver(inside);
      context.addDropResolver(outside, { outside: true });

      dragTo(tab(dock, 'lista'), [-50, 300]);

      expect(inside).not.toHaveBeenCalled();
      const query = expect.objectContaining({ source: { panelId: 'lista' }, x: -50, y: 300 });
      expect(outside).toHaveBeenLastCalledWith(query);
      expect(dock.windows.at(-1)).toMatchObject({ x: 30, y: 40, width: 300, height: 200 });
      expect(dock.windows.at(-1)?.root).toMatchObject({ panels: [{ id: 'lista' }] });
    });

    it('si quien decide fuera falla, avisa a `onError` y no se suelta nada', () => {
      const error = new Error('boom');
      const { dock, context, onError } = hosting();
      context.addDropResolver(
        () => {
          throw error;
        },
        { outside: true },
      );

      dragTo(tab(dock, 'lista'), [-50, 300]);

      expect(onError).toHaveBeenCalledWith(error);
      expect(dock.windows).toHaveLength(1);
    });

    it('si se libera la raíz en la que empezó el arrastre, el arrastre termina', () => {
      const { dock, hosted, inside } = hosting({ hostDocument: document });
      dock.movePanel('lista', { groupId: 'der' });
      dragTo(inside('.dock-tab[data-panel-id="lista"]'), [100, 100], { drop: false });
      expect(inside('.dock-drag-ghost')).toBeDefined();

      hosted.dispose();
      pointer(document.body, 'pointerup', { clientX: 700, clientY: 500 });

      expect(document.querySelector('.dock-drag-ghost, .dock-drop-overlay')).toBeNull();
      expect(sketch(dock.model.state)).toBe('(mapa*) w1{>(camara lista*)}');
    });

    it('la ventana popout que al soltar deja de serlo enseña en el dock dónde va a flotar', () => {
      const { dock, context, windowId, hosted, inside } = hosting({ hostDocument: document });
      dock.updateWindow(windowId, { popout: true });
      context.addDropResolver(() => ({ key: 'flota', target: { position: 'window', bounds: { x: 300, y: 200 } } }));

      dragTo(inside('.dock-tabs'), [700, 500], { drop: false });

      expect(box(find(dock, '.dock-drop-overlay'))).toEqual([300, 200, 400, 300]);
      expect(hosted.element.querySelector('.dock-drop-overlay')).toBeNull();

      pointer(document.body, 'pointerup', { clientX: 700, clientY: 500 });

      expect(dock.findWindow(windowId)).toMatchObject({ x: 300, y: 200, width: 400, height: 300 });
      expect(dock.findWindow(windowId)?.popout).toBeUndefined();
    });

    it('al cambiar el tamaño de la raíz de la ventana a mitad del arrastre, el sitio se ajusta', () => {
      const { dock, hosted, inside } = hosting({ hostDocument: document });
      dragTo(tab(dock, 'lista'), [250, 200], { drop: false });

      hosted.layout(640, 480);

      expect(box(inside('.dock-drop-overlay'))).toEqual([0, 0, 640, 480]);
    });
  });
});

describe('createDock: componentes y cabeceras por función', () => {
  it('`components` puede ser una función que recibe el nombre', () => {
    const resolve = vi.fn((/** @type {string} */ name) =>
      name === 'texto' ? (/** @type {PanelContext} */ context) => createContent(context) : undefined,
    );
    const container = createContainer();
    const dock = createDock(container, { layout: twoGroups(), components: resolve });
    docks.push(dock);
    dock.layout(800, 600);

    expect(panel(dock, 'mapa').textContent).toBe('mapa');
    // Se le pregunta al crear cada contenido: el de `lista` aún no se ha visto.
    expect(resolve).toHaveBeenCalledTimes(2);

    dock.setActivePanel('lista');
    expect(resolve).toHaveBeenCalledTimes(3);
  });

  it('el nombre que la función no conoce enseña su hueco, y lo que devuelva después vale para los que vengan', () => {
    /** @type {Record<string, import('../index.js').PanelFactory>} */
    const known = {};
    const container = createContainer();
    const dock = createDock(container, { layout: twoGroups(), components: (name) => known[name] });
    docks.push(dock);
    dock.layout(800, 600);
    expect(panel(dock, 'mapa').querySelector('.dock-panel-missing')?.textContent).toBe('texto');

    known.texto = createContent;
    dock.setActivePanel('lista');

    expect(panel(dock, 'lista').textContent).toBe('lista');
  });

  it('si la función falla, avisa a `onError` y el panel enseña su hueco', () => {
    const failure = new Error('Sin registro');
    const onError = vi.fn();
    const container = createContainer();
    const dock = createDock(container, {
      layout: twoGroups(),
      onError,
      components: () => {
        throw failure;
      },
    });
    docks.push(dock);
    dock.layout(800, 600);

    expect(onError).toHaveBeenCalledWith(failure);
    expect(panel(dock, 'mapa').querySelector('.dock-panel-missing')).not.toBeNull();
  });

  it('`headers` también: la cabecera que la función no conoce se queda con las pestañas', () => {
    /** @type {Record<string, import('../index.js').HeaderFactory>} */
    const known = {};
    const { dock } = setup({ headers: (name) => known[name] });

    dock.updateGroup('der', { header: 'titulo' });
    expect(cell(dock, 'der').querySelector('.dock-tabs')).not.toBeNull();

    // Se le vuelve a preguntar cuando el grupo cambia.
    known.titulo = () => {
      const element = document.createElement('div');
      element.className = 'titulo';
      return { element };
    };
    dock.updatePanel('camara', { title: 'Otra' });

    expect(cell(dock, 'der').querySelector('.dock-tabs')).toBeNull();
    expect(cell(dock, 'der').querySelector('.titulo')).not.toBeNull();
  });

  it('una función no cambia quién manda en `tabs` y en `none`', () => {
    const resolve = vi.fn(() => undefined);
    const { dock } = setup({ headers: resolve });

    dock.updateGroup('der', { header: 'none' });

    expect(cell(dock, 'der').querySelector('.dock-group-header')).toBeNull();
    expect(resolve).not.toHaveBeenCalledWith('none');
  });
});

describe('createDock: mínimos de los grupos que cambian', () => {
  it('`minimumGroupWidth` se puede cambiar, y el layout se reparte de nuevo', () => {
    const { dock } = setup();
    expect(dock.minimumGroupWidth).toBe(100);
    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 300, 600]);

    dock.minimumGroupWidth = 350;

    expect(dock.minimumGroupWidth).toBe(350);
    expect(box(cell(dock, 'izq'))).toEqual([0, 0, 350, 600]);
    expect(box(panel(dock, 'camara'))[0]).toBe(350);
    expect(dock.minimumSize.width).toBe(700);
  });

  it('`minimumGroupHeight`, también', () => {
    const { dock } = setup({ minimumGroupHeight: 40 });
    expect(dock.minimumGroupHeight).toBe(40);

    dock.minimumGroupHeight = 250;

    expect(dock.minimumSize.height).toBe(250);
  });

  it('el mínimo propio de un grupo sigue mandando sobre el del dock', () => {
    const { dock } = setup();
    dock.updateGroup('izq', { minimumWidth: 120 });

    dock.minimumGroupWidth = 350;

    expect(dock.minimumSize.width).toBe(470);
  });

  it('vale también para los grupos de una ventana', () => {
    const { dock } = setup();
    dock.movePanel('lista', { position: 'window', bounds: { x: 10, y: 10, width: 200, height: 150 } });
    const frame = find(dock, '.dock-window');
    expect(box(frame).slice(2)).toEqual([200, 150]);

    dock.minimumGroupWidth = 260;
    dock.minimumGroupHeight = 180;

    // La ventana no baja del mínimo de su grupo.
    expect(box(frame).slice(2)).toEqual([260, 180]);
  });
});
