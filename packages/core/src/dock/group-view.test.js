import { afterEach, describe, expect, it, vi } from 'vitest';
import { LayoutModel } from '../model/layout-model.js';
import { findGroup } from '../model/layout.js';
import { GroupView } from './group-view.js';

/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../dnd/drag-controller.js').DragSource} DragSource */
/** @typedef {import('./dock.js').Dock} Dock */
/** @typedef {import('./group-view.js').HeaderFactory} HeaderFactory */

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * Cabecera propia de prueba: un `div` con la clase `name`.
 *
 * @param {string} name
 */
function createHeader(name) {
  const renderer = { element: document.createElement('div'), update: vi.fn(), dispose: vi.fn() };
  renderer.element.className = name;
  const factory = vi.fn((/** @type {import('./group-view.js').HeaderContext} */ _context) => renderer);
  return { renderer, factory };
}

/**
 * Vista del grupo `g`, con los paneles `a` y `b`.
 *
 * @param {Object} [options]
 * @param {string} [options.groupHeader] Cabecera que pide el grupo.
 * @param {string} [options.header] Cabecera por defecto del dock.
 * @param {Record<string, HeaderFactory>} [options.headers]
 */
function setup({ groupHeader, header = 'tabs', headers = {} } = {}) {
  const model = new LayoutModel({
    layout: {
      version: 1,
      root: { type: 'group', id: 'g', panels: [{ id: 'a', title: 'Mapa' }, { id: 'b' }], header: groupHeader },
    },
  });
  const root = document.createElement('div');
  document.body.appendChild(root);
  const startDrag = vi.fn((/** @type {PointerEvent} */ _event, /** @type {DragSource} */ _source) => true);
  const dock = /** @type {Dock} */ (
    /** @type {unknown} */ ({ element: root, model, labels: { close: 'Cerrar' }, contentId: (/** @type {string} */ id) => id, startDrag })
  );
  const onError = vi.fn();

  const view = new GroupView(group(model), { dock, header, headers, onError });
  // Como hace el grid: la vista va dentro del hueco de su grupo.
  const cell = document.createElement('div');
  cell.appendChild(view.element);
  root.appendChild(cell);

  return { model, dock, view, cell, root, startDrag, onError };
}

/**
 * Pulsa con el puntero sobre un elemento.
 *
 * @param {Element | null | undefined} target
 * @param {PointerEventInit} [init]
 */
function press(target, init = {}) {
  if (!target) throw new Error('No hay elemento sobre el que pulsar');
  const event = new PointerEvent('pointerdown', { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/**
 * @param {LayoutModel} model
 * @returns {GroupNode}
 */
function group(model) {
  const found = findGroup(model.state, 'g');
  if (!found) throw new Error('No existe el grupo "g"');
  return found;
}

/**
 * Cambia la cabecera del grupo en el modelo y lo refleja en la vista.
 *
 * @param {ReturnType<typeof setup>} context
 * @param {string | undefined} header
 */
function setHeader({ model, view }, header) {
  model.dispatch({ type: 'updateGroup', groupId: 'g', changes: { header } });
  view.update(group(model));
}

/** Clases de los hijos directos de la vista. @param {GroupView} view */
const parts = (view) => [...view.element.children].map((child) => child.className);

/**
 * Da a un elemento la posición y el tamaño que jsdom no calcula.
 *
 * @param {HTMLElement} element
 * @param {{ top?: number, left?: number, width?: number, height?: number, parent?: HTMLElement | null }} box
 */
function place(element, { top = 0, left = 0, width = 0, height = 0, parent = null }) {
  Object.defineProperties(element, {
    offsetTop: { configurable: true, value: top },
    offsetLeft: { configurable: true, value: left },
    offsetWidth: { configurable: true, value: width },
    offsetHeight: { configurable: true, value: height },
    offsetParent: { configurable: true, value: parent },
  });
}

describe('GroupView', () => {
  describe('estructura', () => {
    it('pinta la cabecera y, debajo, la zona de contenido', () => {
      const { view } = setup();

      expect(view.element.className).toBe('dock-group');
      expect(parts(view)).toEqual(['dock-group-header', 'dock-group-body']);
      expect(view.body).toBe(view.element.lastElementChild);
    });

    it('la zona de contenido está vacía: el contenido vive en otra capa', () => {
      const { view } = setup();

      expect(view.body.childElementCount).toBe(0);
    });

    it('crea sus elementos en el documento del dock, no en el global', () => {
      const otherDocument = document.implementation.createHTMLDocument('popout');
      const model = new LayoutModel({
        layout: { version: 1, root: { type: 'group', id: 'g', panels: [{ id: 'a' }] } },
      });
      const dock = /** @type {Dock} */ (
        /** @type {unknown} */ ({
          element: otherDocument.createElement('div'),
          model,
          labels: { close: 'Cerrar' },
          contentId: (/** @type {string} */ id) => id,
        })
      );

      const view = new GroupView(group(model), { dock, header: 'tabs', headers: {}, onError: vi.fn() });

      expect(view.element.ownerDocument).toBe(otherDocument);
      expect(view.body.ownerDocument).toBe(otherDocument);
      expect(view.element.querySelector('.dock-tab')?.ownerDocument).toBe(otherDocument);
    });
  });

  describe('cabecera', () => {
    it('por defecto usa las pestañas', () => {
      const { view } = setup();

      expect(view.element.dataset.header).toBe('tabs');
      expect(view.element.querySelectorAll('.dock-group-header > .dock-tabs > .dock-tab')).toHaveLength(2);
    });

    it('con `none` no hay cabecera', () => {
      const { view } = setup({ groupHeader: 'none' });

      expect(view.element.dataset.header).toBe('none');
      expect(parts(view)).toEqual(['dock-group-body']);
    });

    it('usa la cabecera por defecto del dock si el grupo no pide otra', () => {
      const { view } = setup({ header: 'none' });

      expect(parts(view)).toEqual(['dock-group-body']);
    });

    it('la cabecera que pide el grupo manda sobre la del dock', () => {
      const { view } = setup({ header: 'none', groupHeader: 'tabs' });

      expect(view.element.dataset.header).toBe('tabs');
      expect(view.element.querySelector('.dock-tabs')).not.toBeNull();
    });

    it('usa una cabecera propia, que recibe el grupo y el dock', () => {
      const camera = createHeader('camara');

      const { model, dock, view } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      expect(view.element.dataset.header).toBe('camera');
      expect(view.element.querySelector('.dock-group-header')?.firstElementChild).toBe(camera.renderer.element);
      expect(camera.factory).toHaveBeenCalledExactlyOnceWith({
        group: group(model),
        dock,
        actions: view.element.querySelector('.dock-group-actions'),
      });
    });

    it('una cabecera propia puede llamarse como una de las del core', () => {
      const tabs = createHeader('mis-pestanas');

      const { view } = setup({ headers: { tabs: tabs.factory } });

      expect(view.element.querySelector('.dock-group-header')?.firstElementChild).toBe(tabs.renderer.element);
    });

    it('un nombre desconocido se queda con las pestañas', () => {
      const { view } = setup({ groupHeader: 'no-existe' });

      expect(view.element.dataset.header).toBe('tabs');
      expect(view.element.querySelector('.dock-tabs')).not.toBeNull();
    });

    it('un nombre heredado de Object no cuenta como cabecera propia', () => {
      const { view, onError } = setup({ groupHeader: 'toString' });

      expect(view.element.dataset.header).toBe('tabs');
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('pasa el grupo a la cabecera sin volver a crearla', () => {
      const camera = createHeader('camara');
      const { model, view } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      view.update(group(model));

      expect(camera.factory).toHaveBeenCalledOnce();
      expect(camera.renderer.update).toHaveBeenCalledExactlyOnceWith(group(model));
      expect(camera.renderer.dispose).not.toHaveBeenCalled();
    });

    it('refleja el grupo en las pestañas', () => {
      const { model, view } = setup();

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      view.update(group(model));

      expect(view.element.querySelector('.dock-tab-active')?.getAttribute('data-panel-id')).toBe('b');
    });

    it('cambia de cabecera cuando el grupo pide otra', () => {
      const camera = createHeader('camara');
      const context = setup({ headers: { camera: camera.factory } });

      setHeader(context, 'camera');

      expect(context.view.element.dataset.header).toBe('camera');
      expect(context.view.element.querySelector('.dock-tabs')).toBeNull();
      expect(parts(context.view)).toEqual(['dock-group-header', 'dock-group-body']);
      expect(context.view.element.querySelector('.dock-group-header')?.firstElementChild).toBe(
        camera.renderer.element,
      );
    });

    it('al cambiar de cabecera destruye la anterior', () => {
      const camera = createHeader('camara');
      const context = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      setHeader(context, 'tabs');

      expect(camera.renderer.dispose).toHaveBeenCalledOnce();
      expect(camera.renderer.element.isConnected).toBe(false);
      expect(context.view.element.querySelector('.dock-tabs')).not.toBeNull();
    });

    it('quita y vuelve a poner la cabecera sin tocar la zona de contenido', () => {
      const context = setup();
      const { body } = context.view;

      setHeader(context, 'none');
      expect(parts(context.view)).toEqual(['dock-group-body']);

      setHeader(context, undefined);
      expect(parts(context.view)).toEqual(['dock-group-header', 'dock-group-body']);
      expect(context.view.body).toBe(body);
    });
  });

  describe('errores de una cabecera propia', () => {
    it('si falla al crearse, avisa a `onError` y el grupo se queda sin cabecera', () => {
      const error = new Error('boom');

      const { view, onError } = setup({
        groupHeader: 'rota',
        headers: {
          rota: () => {
            throw error;
          },
        },
      });

      expect(onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(parts(view)).toEqual(['dock-group-body']);
    });

    it('si no devuelve `element`, avisa a `onError` y el grupo se queda sin cabecera', () => {
      const { view, onError } = setup({
        groupHeader: 'vacia',
        headers: { vacia: () => /** @type {any} */ ({}) },
      });

      expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError));
      expect(parts(view)).toEqual(['dock-group-body']);
    });

    it('si falla al actualizarse, avisa a `onError` y sigue', () => {
      const error = new Error('boom');
      const camera = createHeader('camara');
      camera.renderer.update.mockImplementation(() => {
        throw error;
      });
      const { model, view, onError } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      view.update(group(model));

      expect(onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(view.element.querySelector('.dock-group-header')).not.toBeNull();
    });

    it('si falla al destruirse, avisa a `onError` y la cabecera se cambia igual', () => {
      const error = new Error('boom');
      const camera = createHeader('camara');
      camera.renderer.dispose.mockImplementation(() => {
        throw error;
      });
      const context = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      setHeader(context, 'tabs');

      expect(context.onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(context.view.element.querySelector('.dock-tabs')).not.toBeNull();
    });
  });

  describe('insets', () => {
    it('mide lo que la cabecera y los bordes le quitan al hueco', () => {
      const { view, cell } = setup();
      place(cell, { width: 400, height: 300 });
      place(view.body, { top: 36, left: 4, width: 392, height: 260, parent: cell });

      expect(view.insets).toEqual({ top: 36, right: 4, bottom: 4, left: 4 });
    });

    it('suma los elementos posicionados que haya entre el contenido y el hueco', () => {
      const { view, cell } = setup();
      place(cell, { width: 400, height: 300 });
      place(view.element, { top: 4, left: 4, width: 392, height: 292, parent: cell });
      place(view.body, { top: 32, left: 0, width: 392, height: 260, parent: view.element });

      expect(view.insets).toEqual({ top: 36, right: 4, bottom: 4, left: 4 });
    });

    it('son cero mientras la vista no está en un hueco', () => {
      const { view } = setup();
      view.element.remove();

      expect(view.insets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    });

    it('no vuelve a medir hasta que algo cambia', () => {
      const { view, cell } = setup();
      place(cell, { width: 400, height: 300 });
      place(view.body, { top: 32, width: 400, height: 268, parent: cell });
      const first = view.insets;

      place(view.body, { top: 48, width: 400, height: 252, parent: cell });

      expect(view.insets).toBe(first);
    });

    it('`invalidateInsets` hace que se midan otra vez', () => {
      const { view, cell } = setup();
      place(cell, { width: 400, height: 300 });
      place(view.body, { top: 32, width: 400, height: 268, parent: cell });
      expect(view.insets.top).toBe(32);

      place(view.body, { top: 48, width: 400, height: 252, parent: cell });
      view.invalidateInsets();

      expect(view.insets.top).toBe(48);
    });

    it('`update` hace que se midan otra vez: la cabecera puede haber cambiado', () => {
      const context = setup();
      const { view, cell } = context;
      place(cell, { width: 400, height: 300 });
      place(view.body, { top: 32, width: 400, height: 268, parent: cell });
      expect(view.insets.top).toBe(32);

      place(view.body, { top: 0, width: 400, height: 300, parent: cell });
      setHeader(context, 'none');

      expect(view.insets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    });
  });

  describe('pestañas', () => {
    it('`tabs` devuelve las pestañas de la cabecera, en orden', () => {
      const { view } = setup();

      expect(view.tabs.map((tab) => tab.dataset.panelId)).toEqual(['a', 'b']);
      expect(view.tabs.every((tab) => tab.classList.contains('dock-tab'))).toBe(true);
    });

    it('en una cabecera propia, son sus elementos con `data-panel-id`', () => {
      const camera = createHeader('camara');
      camera.renderer.element.innerHTML = '<span data-panel-id="b"></span><i></i><span data-panel-id="a"></span>';
      const { view } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      expect(view.tabs.map((tab) => tab.dataset.panelId)).toEqual(['b', 'a']);
    });

    it('sin cabecera no hay pestañas', () => {
      const { view } = setup({ groupHeader: 'none' });

      expect(view.tabs).toEqual([]);
    });

    it('`hasHeader` dice si el grupo tiene cabecera', () => {
      const context = setup();
      expect(context.view.hasHeader).toBe(true);

      setHeader(context, 'none');
      expect(context.view.hasHeader).toBe(false);

      setHeader(context, 'tabs');
      expect(context.view.hasHeader).toBe(true);
    });

    it('`swaps` dice si el grupo intercambia en lugar de apilar', () => {
      const headers = {
        camara: () => ({ element: document.createElement('div'), swap: true }),
        barra: () => ({ element: document.createElement('div') }),
      };
      const context = setup({ headers });
      expect(context.view.swaps).toBe(false);

      setHeader(context, 'none');
      expect(context.view.swaps).toBe(true);

      setHeader(context, 'camara');
      expect(context.view.swaps).toBe(true);

      setHeader(context, 'barra');
      expect(context.view.swaps).toBe(false);
    });

    it('una cabecera propia que falla al crearse no cuenta como cabecera', () => {
      const { view } = setup({
        groupHeader: 'rota',
        headers: {
          rota: () => {
            throw new Error('no se puede crear');
          },
        },
      });

      expect(view.hasHeader).toBe(false);
    });
  });

  describe('arrastre', () => {
    it('pulsar en una pestaña prepara el arrastre de su panel', () => {
      const { view, startDrag } = setup();

      const event = press(view.tabs[1].querySelector('.dock-tab-title'));

      expect(startDrag).toHaveBeenCalledTimes(1);
      expect(startDrag).toHaveBeenCalledWith(event, { panelId: 'b' });
    });

    it('pulsar en la cabecera, fuera de las pestañas, prepara el arrastre del grupo', () => {
      const { view, startDrag } = setup();

      const event = press(view.element.querySelector('.dock-tabs'));

      expect(startDrag).toHaveBeenCalledWith(event, { groupId: 'g' });
    });

    it('pulsar en el botón de cerrar no prepara ningún arrastre', () => {
      const { view, startDrag } = setup();

      press(view.tabs[0].querySelector('.dock-tab-close'));

      expect(startDrag).not.toHaveBeenCalled();
    });

    it('pulsar en la zona de contenido tampoco', () => {
      const { view, startDrag } = setup();

      press(view.body);

      expect(startDrag).not.toHaveBeenCalled();
    });

    it('una cabecera propia arrastra el grupo desde cualquier punto', () => {
      const camera = createHeader('camara');
      camera.renderer.element.innerHTML = '<span class="titulo">Cámara</span>';
      const { startDrag } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      const event = press(camera.renderer.element.querySelector('.titulo'));

      expect(startDrag).toHaveBeenCalledWith(event, { groupId: 'g' });
    });

    it('en una cabecera propia, un elemento con `data-panel-id` arrastra ese panel', () => {
      const camera = createHeader('camara');
      camera.renderer.element.innerHTML = '<span data-panel-id="b"><b>Lista</b></span>';
      const { startDrag } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      const event = press(camera.renderer.element.querySelector('b'));

      expect(startDrag).toHaveBeenCalledWith(event, { panelId: 'b' });
    });

    it('sus botones, enlaces y campos no arrastran', () => {
      const camera = createHeader('camara');
      camera.renderer.element.innerHTML =
        '<button><i></i></button><a href="#">x</a><input /><select></select><textarea></textarea>';
      const { startDrag } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      for (const control of camera.renderer.element.querySelectorAll('i, a, input, select, textarea')) press(control);

      expect(startDrag).not.toHaveBeenCalled();
    });

    it('la cabecera puede evitar el arrastre con `preventDefault`', () => {
      const camera = createHeader('camara');
      camera.renderer.element.addEventListener('pointerdown', (event) => event.preventDefault());
      const { startDrag } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      press(camera.renderer.element);

      expect(startDrag).not.toHaveBeenCalled();
    });

    it('si el dock está dentro de un panel de otro dock, ese panel no cuenta como pestaña', () => {
      const { view, root, startDrag } = setup({ groupHeader: 'camera', headers: { camera: createHeader('c').factory } });
      const outer = document.createElement('div');
      outer.dataset.panelId = 'de-otro-dock';
      document.body.appendChild(outer).appendChild(root);

      const event = press(view.element.querySelector('.c'));

      expect(startDrag).toHaveBeenCalledWith(event, { groupId: 'g' });
    });

    it('al cambiar de cabecera, la nueva también arrastra', () => {
      const camera = createHeader('camara');
      const context = setup({ headers: { camera: camera.factory } });

      setHeader(context, 'camera');
      const event = press(camera.renderer.element);

      expect(context.startDrag).toHaveBeenCalledWith(event, { groupId: 'g' });
    });
  });

  describe('dispose', () => {
    it('destruye la cabecera y quita la vista del DOM', () => {
      const camera = createHeader('camara');
      const { view, cell } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      view.dispose();

      expect(camera.renderer.dispose).toHaveBeenCalledOnce();
      expect(cell.childElementCount).toBe(0);
    });

    it('llamarlo dos veces no destruye la cabecera dos veces', () => {
      const camera = createHeader('camara');
      const { view } = setup({ groupHeader: 'camera', headers: { camera: camera.factory } });

      view.dispose();
      view.dispose();

      expect(camera.renderer.dispose).toHaveBeenCalledOnce();
    });
  });
});
