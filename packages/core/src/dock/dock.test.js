import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LayoutError } from '../model/layout.js';
import { sketch } from '../model/testing.js';
import { createDock } from './dock.js';

/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./dock.js').Dock} Dock */
/** @typedef {import('./dock.js').DockOptions} DockOptions */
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
      expect(camera).toHaveBeenCalledExactlyOnceWith({ group: expect.objectContaining({ id: 'der' }), dock });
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

    it('por defecto no está bloqueado', () => {
      const { dock } = setup();

      expect(dock.locked).toBe(false);
    });

    it('el botón de cerrar dice `Cerrar` si no se da otro texto', () => {
      const { dock } = setup();

      expect(dock.labels).toEqual({ close: 'Cerrar' });
      expect(find(dock, '.dock-tab-close').title).toBe('Cerrar');
    });

    it('`labels` cambia los textos, y no se pueden tocar después', () => {
      const { dock } = setup({ labels: { close: 'Close' } });

      expect(find(dock, '.dock-tab-close').title).toBe('Close');
      expect(Object.isFrozen(dock.labels)).toBe(true);
    });
  });

  describe('tamaño', () => {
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

    it('después, los cambios del modelo ya no se pintan', () => {
      const { dock, texto } = setup();
      dock.dispose();
      texto.mockClear();

      dock.model.dispatch({ type: 'setActivePanel', panelId: 'lista' });

      expect(texto).not.toHaveBeenCalled();
    });
  });
});
