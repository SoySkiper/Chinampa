import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeLayout } from '../grid/geometry.js';
import { LayoutModel } from '../model/layout-model.js';
import { findPanel } from '../model/layout.js';
import { sketch } from '../model/testing.js';
import { PanelLayer } from './panel-layer.js';

/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./group-view.js').Insets} Insets */
/** @typedef {ReturnType<typeof createContent>} TestContent */

/** Capas creadas en el test en curso. @type {PanelLayer[]} */
const layers = [];

afterEach(() => {
  // Cada capa escucha a la ventana hasta que se destruye.
  for (const layer of layers.splice(0)) layer.dispose();
  vi.useRealTimers();
  document.body.replaceChildren();
});

/**
 * @param {HTMLElement} container
 * @param {import('./panel-layer.js').PanelLayerOptions} options
 */
function createLayer(container, options) {
  const layer = new PanelLayer(container, options);
  layers.push(layer);
  return layer;
}

/**
 * `H[(a* b) (c*)]`. En 800 × 600, el grupo `izq` mide 300 de ancho.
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
      { type: 'group', id: 'izq', panels: [{ id: 'a', component: 'mapa', title: 'Mapa' }, { id: 'b' }] },
      { type: 'group', id: 'der', panels: [{ id: 'c' }] },
    ],
    sizes: [300, 500],
  },
});

/** @param {PanelState} panel */
function createContent(panel) {
  const element = document.createElement('div');
  element.className = 'contenido';
  element.textContent = panel.id;
  return { element, update: vi.fn(), layout: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
}

/**
 * @param {Object} [options]
 * @param {LayoutInput | null} [options.layout] `null` para un modelo vacío.
 * @param {Record<string, Partial<Insets>>} [options.insets] Márgenes por id de grupo.
 * @param {[number, number] | null} [options.size] `null` para no pintar todavía.
 */
function setup({ layout = twoGroups(), insets = {}, size = [800, 600] } = {}) {
  const model = layout ? new LayoutModel({ layout }) : new LayoutModel();
  /** Contenidos creados para cada panel, en orden. @type {Map<string, TestContent[]>} */
  const created = new Map();
  const createRenderer = vi.fn((/** @type {PanelState} */ panel) => {
    const content = createContent(panel);
    created.set(panel.id, [...(created.get(panel.id) ?? []), content]);
    return content;
  });
  const getInsets = vi.fn((/** @type {string} */ groupId) => ({
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    ...insets[groupId],
  }));
  const onError = vi.fn();

  const container = document.createElement('div');
  document.body.appendChild(container);
  const getId = (/** @type {string} */ panelId) => `contenido-${panelId}`;
  const layer = createLayer(container, { model, createRenderer, getInsets, getId, onError });

  let current = size;
  /** Pinta el estado actual del modelo, como hace el dock tras cada pintado del grid. */
  const render = (width = current?.[0] ?? 800, height = current?.[1] ?? 600) => {
    current = [width, height];
    const { state } = model;
    layer.render({ state, layout: state.root ? computeLayout(state.root, width, height, () => ({})) : null });
  };
  if (size) {
    render();
    model.onDidChange(() => render());
  }

  /**
   * El último contenido creado para ese panel.
   *
   * @param {string} id
   */
  const content = (id) => {
    const found = created.get(id)?.at(-1);
    if (!found) throw new Error(`No se ha creado el contenido del panel "${id}"`);
    return found;
  };
  return { model, layer, container, createRenderer, getInsets, onError, render, content, created };
}

/**
 * @param {PanelLayer} layer
 * @param {string} id
 */
function wrapper(layer, id) {
  const element = layer.element.querySelector(`.dock-panel[data-panel-id="${id}"]`);
  if (!(element instanceof HTMLElement)) throw new Error(`No hay contenido para el panel "${id}"`);
  return element;
}

/** @param {PanelLayer} layer */
const panelIds = (layer) => [...layer.element.children].map((element) => element.getAttribute('data-panel-id'));

/** @param {PanelLayer} layer */
const visibleIds = (layer) =>
  [...layer.element.children]
    .filter((element) => !element.classList.contains('dock-panel-hidden'))
    .map((element) => element.getAttribute('data-panel-id'));

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

/**
 * Cambios en la lista de hijos de `element` mientras se ejecuta `run`.
 *
 * @param {HTMLElement} element
 * @param {() => void} run
 */
function childChanges(element, run) {
  const observer = new MutationObserver(() => {});
  observer.observe(element, { childList: true, subtree: true });
  run();
  const records = observer.takeRecords();
  observer.disconnect();
  return records;
}

describe('PanelLayer', () => {
  describe('estructura', () => {
    it('añade la capa al contenedor', () => {
      const { layer, container } = setup();

      expect(layer.element.parentElement).toBe(container);
      expect(layer.element.className).toBe('dock-panels');
    });

    it('crea sus elementos en el documento del contenedor, no en el global', () => {
      const otherDocument = document.implementation.createHTMLDocument('popout');
      const model = new LayoutModel({ layout: twoGroups() });

      const layer = createLayer(otherDocument.body, {
        model,
        createRenderer: (panel) => ({ element: otherDocument.createElement(panel.id === 'a' ? 'section' : 'div') }),
        getInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        getId: (panelId) => panelId,
        onError: vi.fn(),
      });
      layer.render({
        state: model.state,
        layout: computeLayout(/** @type {any} */ (model.state.root), 800, 600, () => ({})),
      });

      expect(layer.element.ownerDocument).toBe(otherDocument);
      expect(wrapper(layer, 'a').ownerDocument).toBe(otherDocument);
    });

    it('cada panel a la vista tiene un envoltorio, hijo directo de la capa, con su contenido', () => {
      const { layer, content } = setup();

      expect(panelIds(layer)).toEqual(['a', 'c']);
      expect(wrapper(layer, 'a').className).toBe('dock-panel');
      expect(wrapper(layer, 'a').firstElementChild).toBe(content('a').element);
    });
  });

  describe('colocación', () => {
    it('coloca cada panel sobre el hueco de su grupo', () => {
      const { layer } = setup();

      expect(box(wrapper(layer, 'a'))).toEqual([0, 0, 300, 600]);
      expect(box(wrapper(layer, 'c'))).toEqual([300, 0, 500, 600]);
    });

    it('descuenta los márgenes del grupo: la cabecera y la separación', () => {
      const { layer } = setup({
        insets: { izq: { top: 32 }, der: { top: 36, right: 4, bottom: 4, left: 4 } },
      });

      expect(box(wrapper(layer, 'a'))).toEqual([0, 32, 300, 568]);
      expect(box(wrapper(layer, 'c'))).toEqual([304, 36, 492, 560]);
    });

    it('con márgenes mayores que el hueco, el tamaño se queda en cero', () => {
      const { layer } = setup({ insets: { izq: { top: 400, bottom: 400, left: 200, right: 200 } } });

      expect(box(wrapper(layer, 'a'))).toEqual([200, 400, 0, 0]);
    });

    it('sigue al layout cuando cambia el tamaño', () => {
      const { layer, render } = setup();

      render(1600, 300);

      expect(box(wrapper(layer, 'a'))).toEqual([0, 0, 600, 300]);
      expect(box(wrapper(layer, 'c'))).toEqual([600, 0, 1000, 300]);
    });

    it('sigue al modelo cuando se arrastra un sash', () => {
      const { model, layer } = setup();

      model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });

      expect(box(wrapper(layer, 'a'))).toEqual([0, 0, 400, 600]);
      expect(box(wrapper(layer, 'c'))).toEqual([400, 0, 400, 600]);
    });

    it('lee los márgenes una vez por grupo y pintado', () => {
      const { getInsets, render } = setup();
      getInsets.mockClear();

      render();

      expect(getInsets.mock.calls).toEqual([['izq'], ['der']]);
    });

    it('sin layout todavía, no crea nada', () => {
      const { model, layer, createRenderer, render } = setup({ size: null });

      layer.render({ state: model.state, layout: null });

      expect(layer.element.childElementCount).toBe(0);
      expect(createRenderer).not.toHaveBeenCalled();

      render();
      expect(panelIds(layer)).toEqual(['a', 'c']);
    });
  });

  describe('creación del contenido', () => {
    it('crea el contenido de un panel la primera vez que se ve', () => {
      const { model, layer, createRenderer } = setup();
      expect(createRenderer.mock.calls.map(([panel]) => panel.id)).toEqual(['a', 'c']);

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      expect(createRenderer.mock.calls.map(([panel]) => panel.id)).toEqual(['a', 'c', 'b']);
      expect(panelIds(layer)).toEqual(['a', 'c', 'b']);
    });

    it('el renderer recibe los datos del panel', () => {
      const { model, createRenderer } = setup();

      expect(createRenderer.mock.calls[0][0]).toBe(findPanel(model.state, 'a')?.panel);
      expect(createRenderer.mock.calls[0][0]).toEqual({ id: 'a', component: 'mapa', title: 'Mapa' });
    });

    it('no vuelve a crear el contenido de un panel que ya se vio', () => {
      const { model, createRenderer, content } = setup();
      const first = content('a');

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      model.dispatch({ type: 'setActivePanel', panelId: 'a' });

      expect(createRenderer).toHaveBeenCalledTimes(3);
      expect(content('a')).toBe(first);
      expect(first.dispose).not.toHaveBeenCalled();
    });

    it('un panel con otro componente es otro contenido', () => {
      const { model, layer, content, created } = setup();
      const first = content('a');

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { component: 'lista' } });

      expect(created.get('a')).toHaveLength(2);
      expect(first.dispose).toHaveBeenCalledOnce();
      expect(first.element.isConnected).toBe(false);
      expect(wrapper(layer, 'a').firstElementChild).toBe(content('a').element);
      expect(box(wrapper(layer, 'a'))).toEqual([0, 0, 300, 600]);
    });
  });

  describe('visibilidad', () => {
    it('solo se ve el panel a la vista de cada grupo', () => {
      const { model, layer } = setup();

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      expect(visibleIds(layer)).toEqual(['c', 'b']);
      expect(wrapper(layer, 'a').classList.contains('dock-panel-hidden')).toBe(true);
    });

    it('conserva en el DOM el contenido que deja de verse', () => {
      const { model, content } = setup();

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      expect(content('a').element.isConnected).toBe(true);
      expect(content('a').dispose).not.toHaveBeenCalled();
    });

    it('avisa al renderer cuando pasa a verse y cuando deja de verse', () => {
      const { model, content } = setup();
      expect(content('a').setVisible.mock.calls).toEqual([[true]]);

      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      expect(content('a').setVisible.mock.calls).toEqual([[true], [false]]);
      expect(content('b').setVisible.mock.calls).toEqual([[true]]);

      model.dispatch({ type: 'setActivePanel', panelId: 'a' });
      expect(content('a').setVisible.mock.calls).toEqual([[true], [false], [true]]);
      expect(content('b').setVisible.mock.calls).toEqual([[true], [false]]);
    });

    it('no repite el aviso si la visibilidad no cambia', () => {
      const { content, render } = setup();

      render();
      render(900, 600);

      expect(content('a').setVisible).toHaveBeenCalledOnce();
    });

    it('avisa de la visibilidad con el contenido ya colocado', () => {
      const model = new LayoutModel({ layout: twoGroups() });
      /** @type {number[][]} */
      const seen = [];
      const layer = createLayer(document.body, {
        model,
        createRenderer: () => {
          const element = document.createElement('div');
          return {
            element,
            setVisible: () => {
              const parent = /** @type {HTMLElement} */ (element.parentElement);
              seen.push(box(parent), [Number(parent.classList.contains('dock-panel-hidden'))]);
            },
          };
        },
        getInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        getId: (panelId) => panelId,
        onError: vi.fn(),
      });

      layer.render({
        state: model.state,
        layout: computeLayout(/** @type {any} */ (model.state.root), 800, 600, () => ({})),
      });

      expect(seen).toEqual([[0, 0, 300, 600], [0], [300, 0, 500, 600], [0]]);
    });
  });

  describe('layout del renderer', () => {
    it('recibe su tamaño al verse por primera vez', () => {
      const { content } = setup({ insets: { izq: { top: 32 } } });

      expect(content('a').layout.mock.calls).toEqual([[300, 568]]);
    });

    it('recibe el tamaño nuevo cuando cambia', () => {
      const { model, content } = setup();

      model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });

      expect(content('a').layout.mock.calls).toEqual([[300, 600], [400, 600]]);
    });

    it('no se llama si solo cambia la posición', () => {
      const { model, layer, content } = setup({
        layout: {
          version: 1,
          root: {
            type: 'branch',
            id: 'root',
            orientation: 'horizontal',
            children: [
              { type: 'group', id: 'izq', panels: [{ id: 'a' }] },
              { type: 'group', id: 'der', panels: [{ id: 'c' }] },
            ],
          },
        },
      });

      model.dispatch({ type: 'moveGroup', groupId: 'izq', target: { groupId: 'der', position: 'right' } });

      expect(box(wrapper(layer, 'a'))).toEqual([400, 0, 400, 600]);
      expect(content('a').layout).toHaveBeenCalledOnce();
    });

    it('no se llama mientras el panel no se ve', () => {
      const { model, content, render } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      content('a').layout.mockClear();

      render(1000, 700);

      expect(content('a').layout).not.toHaveBeenCalled();
    });

    it('al volver a verse recibe el tamaño si cambió mientras estaba oculto', () => {
      const { model, content, render } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      render(1600, 600);
      content('a').layout.mockClear();

      model.dispatch({ type: 'setActivePanel', panelId: 'a' });

      expect(content('a').layout.mock.calls).toEqual([[600, 600]]);
    });

    it('al volver a verse con el mismo tamaño no se repite', () => {
      const { model, content } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });
      content('a').layout.mockClear();

      model.dispatch({ type: 'setActivePanel', panelId: 'a' });

      expect(content('a').layout).not.toHaveBeenCalled();
    });
  });

  describe('update del renderer', () => {
    it('recibe los datos nuevos cuando cambia el título o los parámetros', () => {
      const { model, content } = setup();

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano', params: { zoom: 3 } } });

      expect(content('a').update).toHaveBeenCalledExactlyOnceWith({
        id: 'a',
        component: 'mapa',
        title: 'Plano',
        params: { zoom: 3 },
      });
    });

    it('también lo recibe un panel que no está a la vista', () => {
      const { model, content } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano' } });

      expect(content('a').update).toHaveBeenCalledOnce();
    });

    it('no se llama si el panel no ha cambiado', () => {
      const { model, content, render } = setup();

      model.dispatch({ type: 'setSizes', branchId: 'root', sizes: [400, 400] });
      model.dispatch({ type: 'updatePanel', panelId: 'c', changes: { title: 'Otro' } });
      render(900, 500);

      expect(content('a').update).not.toHaveBeenCalled();
    });
  });

  describe('mover sin recargar', () => {
    it('al pasar un panel a otro grupo, su contenido no cambia de padre', () => {
      const { model, layer, content } = setup();
      const element = wrapper(layer, 'a');

      const records = childChanges(layer.element, () => {
        model.dispatch({ type: 'movePanel', panelId: 'a', target: { groupId: 'der' } });
      });

      expect(sketch(model.state)).toBe('H[(b*) >(c a*)]');
      expect(wrapper(layer, 'a')).toBe(element);
      expect(box(element)).toEqual([300, 0, 500, 600]);
      expect(content('a').dispose).not.toHaveBeenCalled();
      // Solo aparece el contenido de `b`, que hasta ahora no se había visto.
      expect(records.flatMap((record) => [...record.removedNodes])).toEqual([]);
      expect(records.flatMap((record) => [...record.addedNodes])).toEqual([wrapper(layer, 'b')]);
    });

    it('al sacar un panel a un hueco nuevo, su contenido no cambia de padre', () => {
      const { model, layer, createRenderer } = setup();
      const element = wrapper(layer, 'c');

      const records = childChanges(layer.element, () => {
        model.dispatch({ type: 'movePanel', panelId: 'c', target: { groupId: 'izq', position: 'bottom' } });
      });

      expect(wrapper(layer, 'c')).toBe(element);
      expect(box(element)).toEqual([0, 300, 800, 300]);
      expect(createRenderer).toHaveBeenCalledTimes(2);
      expect(records).toEqual([]);
    });

    it('al mover un grupo entero, no se toca la lista de hijos de la capa', () => {
      const { model, layer } = setup();

      const records = childChanges(layer.element, () => {
        model.dispatch({ type: 'moveGroup', groupId: 'der', target: { groupId: 'izq', position: 'left' } });
      });

      expect(records).toEqual([]);
      expect(box(wrapper(layer, 'c'))[0]).toBe(0);
      expect(box(wrapper(layer, 'a'))[0]).toBeGreaterThan(0);
    });

    it('conserva el contenido al cargar un layout que mantiene el panel', () => {
      const { model, layer, content } = setup();
      const element = wrapper(layer, 'a');

      model.fromJSON({
        version: 1,
        root: { type: 'group', id: 'nuevo', panels: [{ id: 'a', component: 'mapa' }, { id: 'x' }] },
      });

      expect(wrapper(layer, 'a')).toBe(element);
      expect(box(element)).toEqual([0, 0, 800, 600]);
      expect(content('a').dispose).not.toHaveBeenCalled();
      expect(content('c').dispose).toHaveBeenCalledOnce();
      expect(panelIds(layer)).toEqual(['a']);
    });
  });

  describe('cierre', () => {
    it('al cerrar un panel, quita su contenido y avisa al renderer', () => {
      const { model, layer, content } = setup();

      model.dispatch({ type: 'removePanel', panelId: 'c' });

      expect(panelIds(layer)).toEqual(['a']);
      expect(content('c').dispose).toHaveBeenCalledOnce();
      expect(content('c').element.isConnected).toBe(false);
    });

    it('al cerrar un panel oculto, también destruye su contenido', () => {
      const { model, layer, content } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      model.dispatch({ type: 'removePanel', panelId: 'a' });

      expect(panelIds(layer)).toEqual(['c', 'b']);
      expect(content('a').dispose).toHaveBeenCalledOnce();
    });

    it('con el layout vacío no queda ningún contenido', () => {
      const { model, layer, content } = setup();

      model.dispatch({ type: 'removeGroup', groupId: 'izq' });
      model.dispatch({ type: 'removeGroup', groupId: 'der' });

      expect(layer.element.childElementCount).toBe(0);
      expect(content('a').dispose).toHaveBeenCalledOnce();
      expect(content('c').dispose).toHaveBeenCalledOnce();
    });
  });

  describe('foco', () => {
    it('pulsar dentro de un panel da el foco a su grupo', () => {
      const { model, content } = setup();
      expect(model.state.activeGroupId).toBe('izq');

      content('c').element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));

      expect(model.state.activeGroupId).toBe('der');
    });

    it('se entera aunque el contenido detenga el evento', () => {
      const { model, content } = setup();
      content('c').element.addEventListener('pointerdown', (event) => event.stopPropagation());

      content('c').element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));

      expect(model.state.activeGroupId).toBe('der');
    });

    it('enfocar algo dentro de un panel da el foco a su grupo', () => {
      const { model, content } = setup();
      const input = document.createElement('input');
      content('c').element.appendChild(input);

      input.focus();

      expect(model.state.activeGroupId).toBe('der');
    });

    it('usa el grupo en el que está el panel en ese momento', () => {
      const { model, content } = setup();
      model.dispatch({ type: 'movePanel', panelId: 'c', target: { groupId: 'izq', position: 'bottom' } });
      const moved = model.state.activeGroupId;
      model.dispatch({ type: 'setActiveGroup', groupId: 'izq' });

      content('c').element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));

      expect(model.state.activeGroupId).toBe(moved);
      expect(moved).not.toBe('izq');
    });

    it('al pulsar dentro de un iframe, la ventana pierde el foco y el grupo lo recibe', () => {
      vi.useFakeTimers();
      const { model, content } = setup();
      const frame = document.createElement('iframe');
      content('c').element.appendChild(frame);
      // El evento de foco ya activa el grupo: se devuelve el foco al otro para
      // comprobar que el `blur` de la ventana basta por sí solo.
      frame.focus();
      expect(document.activeElement).toBe(frame);
      model.dispatch({ type: 'setActiveGroup', groupId: 'izq' });

      window.dispatchEvent(new Event('blur'));
      expect(model.state.activeGroupId).toBe('izq');
      vi.advanceTimersByTime(0);

      expect(model.state.activeGroupId).toBe('der');
    });

    it('si la ventana pierde el foco por otro motivo, no cambia nada', () => {
      vi.useFakeTimers();
      const { model } = setup();
      const outside = document.createElement('input');
      document.body.appendChild(outside);
      outside.focus();

      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(1000);

      expect(model.state.activeGroupId).toBe('izq');
    });

    it('con el foco ya dentro de un iframe, sigue al que lo reciba después', () => {
      vi.useFakeTimers();
      const { model, content } = setup();
      const [first, second] = ['a', 'c'].map((id) => content(id).element.appendChild(document.createElement('iframe')));
      // De un iframe a otro no hay ningún evento en este documento: solo
      // cambia el elemento activo.
      const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(second);
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(0);
      expect(model.state.activeGroupId).toBe('der');

      active.mockReturnValue(first);
      vi.advanceTimersByTime(200);

      expect(model.state.activeGroupId).toBe('izq');
      active.mockRestore();
    });

    it('mientras el foco siga en el mismo iframe, no insiste', () => {
      vi.useFakeTimers();
      const { model, content } = setup();
      const frame = content('c').element.appendChild(document.createElement('iframe'));
      const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame);
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(0);
      // Otro grupo recibe el foco por un comando, sin que el usuario toque nada.
      model.dispatch({ type: 'setActiveGroup', groupId: 'izq' });

      vi.advanceTimersByTime(1000);

      expect(model.state.activeGroupId).toBe('izq');
      active.mockRestore();
    });

    it('cuando la ventana recupera el foco, deja de mirar', () => {
      vi.useFakeTimers();
      setup();
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(0);
      expect(vi.getTimerCount()).toBe(1);

      window.dispatchEvent(new Event('focus'));

      expect(vi.getTimerCount()).toBe(0);
    });

    it('si la ventana pierde el foco dos veces seguidas, no mira el doble', () => {
      vi.useFakeTimers();
      setup();

      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(0);

      expect(vi.getTimerCount()).toBe(1);
    });
  });

  describe('errores de un renderer', () => {
    it.each(/** @type {const} */ (['update', 'layout', 'setVisible']))(
      'si `%s` falla, avisa a `onError` y sigue pintando los demás',
      (method) => {
        const error = new Error('boom');
        const { model, layer, content, onError, render } = setup();
        content('a')[method].mockImplementation(() => {
          throw error;
        });

        model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano' } });
        model.dispatch({ type: 'setActivePanel', panelId: 'b' });
        model.dispatch({ type: 'setActivePanel', panelId: 'a' });
        render(1000, 600);

        expect(onError).toHaveBeenCalledWith(error);
        expect(box(wrapper(layer, 'a'))).toEqual([0, 0, 375, 600]);
        expect(box(wrapper(layer, 'c'))).toEqual([375, 0, 625, 600]);
      },
    );

    it('si `dispose` falla, avisa a `onError` y el contenido se quita igual', () => {
      const error = new Error('boom');
      const { model, layer, content, onError } = setup();
      content('c').dispose.mockImplementation(() => {
        throw error;
      });

      model.dispatch({ type: 'removePanel', panelId: 'c' });

      expect(onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(panelIds(layer)).toEqual(['a']);
    });
  });

  describe('comandos durante el pintado', () => {
    it('si un renderer despacha un comando mientras se le pinta, ese cambio se pinta después', () => {
      const model = new LayoutModel({ layout: twoGroups() });
      const layer = createLayer(document.body, {
        model,
        createRenderer: (panel) => ({
          element: document.createElement('div'),
          // Al verse por primera vez, `a` abre otro panel en su grupo.
          setVisible: (visible) => {
            if (visible && panel.id === 'a') {
              model.dispatch({ type: 'addPanel', panel: { id: 'nuevo' }, target: { groupId: 'izq' } });
            }
          },
        }),
        getInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        getId: (panelId) => panelId,
        onError: vi.fn(),
      });
      /** Pintados en curso, para comprobar que no se anidan. */
      let depth = 0;
      let nested = false;
      const render = () => {
        const { state } = model;
        nested ||= depth > 0;
        depth += 1;
        layer.render({ state, layout: computeLayout(/** @type {any} */ (state.root), 800, 600, () => ({})) });
        depth -= 1;
      };
      model.onDidChange(render);

      render();

      expect(sketch(model.state)).toBe('H[>(a b nuevo*) (c*)]');
      expect(nested).toBe(true);
      expect(visibleIds(layer)).toEqual(['c', 'nuevo']);
      expect(wrapper(layer, 'a').classList.contains('dock-panel-hidden')).toBe(true);
      expect(box(wrapper(layer, 'nuevo'))).toEqual([0, 0, 300, 600]);
    });
  });

  describe('dispose', () => {
    it('destruye el contenido de todos los paneles y quita la capa', () => {
      const { model, layer, container, content } = setup();
      model.dispatch({ type: 'setActivePanel', panelId: 'b' });

      layer.dispose();

      expect(container.childElementCount).toBe(0);
      for (const id of ['a', 'b', 'c']) expect(content(id).dispose).toHaveBeenCalledOnce();
    });

    it('llamarlo dos veces no destruye el contenido dos veces', () => {
      const { layer, content } = setup();

      layer.dispose();
      layer.dispose();

      expect(content('a').dispose).toHaveBeenCalledOnce();
    });

    it('después ya no pinta nada', () => {
      const { layer, createRenderer, render } = setup();
      layer.dispose();
      createRenderer.mockClear();

      render(1000, 600);

      expect(createRenderer).not.toHaveBeenCalled();
      expect(layer.element.childElementCount).toBe(0);
    });

    it('deja de escuchar a la ventana', () => {
      vi.useFakeTimers();
      const { layer } = setup();
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(0);
      expect(vi.getTimerCount()).toBe(1);

      layer.dispose();
      expect(vi.getTimerCount()).toBe(0);

      // Si siguiera escuchando, habría dejado una comprobación pendiente.
      window.dispatchEvent(new Event('blur'));
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe('PanelLayer y los lectores de pantalla', () => {
  it('cada envoltorio es el panel de su pestaña, con el título como nombre', () => {
    const { layer } = setup();

    expect(wrapper(layer, 'a').getAttribute('role')).toBe('tabpanel');
    expect(wrapper(layer, 'a').getAttribute('aria-label')).toBe('Mapa');
    // Sin título, su id.
    expect(wrapper(layer, 'c').getAttribute('aria-label')).toBe('c');
  });

  it('lleva el id que el dock le da a ese panel', () => {
    const { model, layer } = setup();

    expect(wrapper(layer, 'a').id).toBe('contenido-a');

    model.dispatch({ type: 'setActivePanel', panelId: 'b' });

    expect(wrapper(layer, 'b').id).toBe('contenido-b');
  });

  it('el nombre sigue al título del panel', () => {
    const { model, layer } = setup();

    model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'Plano' } });
    expect(wrapper(layer, 'a').getAttribute('aria-label')).toBe('Plano');

    model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: undefined } });
    expect(wrapper(layer, 'a').getAttribute('aria-label')).toBe('a');
  });

  it('se le puede dar el foco, pero no es una parada del tabulador', () => {
    const { model, layer } = setup();
    model.dispatch({ type: 'setActiveGroup', groupId: 'izq' });

    expect(wrapper(layer, 'c').tabIndex).toBe(-1);

    wrapper(layer, 'c').focus();

    expect(document.activeElement).toBe(wrapper(layer, 'c'));
    // Como al pulsar dentro: el foco del dock pasa a su grupo.
    expect(model.state.activeGroupId).toBe('der');
  });
});
