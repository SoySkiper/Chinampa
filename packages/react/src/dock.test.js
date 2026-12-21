import { LayoutError } from '@chinampa/core';
import {
  StrictMode,
  act,
  createContext,
  createElement as h,
  lazy,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { sketch } from '../../core/src/model/testing.js';
import { Dock } from './dock.js';
import { useDock, usePanelSize } from './hooks.js';
import { Catch, Texto, cleanup, dragTo, mountDock, panelElement, pointer, render, tab, twoGroups } from './testing.js';

/** @typedef {import('@chinampa/core').PluginContext} PluginContext */
/** @typedef {import('./context.js').DockHandle} DockHandle */
/** @typedef {import('./dock.js').HeaderProps} HeaderProps */
/** @typedef {import('./dock.js').PanelProps} PanelProps */

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Panel con estado propio: un botón que cuenta sus pulsaciones. */
function Contador(/** @type {PanelProps} */ { panel }) {
  const [count, setCount] = useState(0);
  return h('button', { className: 'contador', onClick: () => setCount(count + 1) }, `${panel.title}: ${count}`);
}

/**
 * @param {string} panelId
 * @returns {HTMLElement}
 */
const button = (panelId) => {
  const element = panelElement(panelId)?.querySelector('button');
  if (!element) throw new Error(`El panel "${panelId}" no tiene botón`);
  return element;
};

/** @param {HTMLElement} element */
const click = (element) => act(() => element.click());

/** Cabecera que enseña los títulos de su grupo, con el que está a la vista entre corchetes. */
function Titulos(/** @type {HeaderProps} */ { group }) {
  const titles = group.panels.map((panel) => (panel.id === group.activePanelId ? `[${panel.title}]` : panel.title));
  return h('div', { className: 'titulos' }, titles.join(' '));
}

/** El layout de dos grupos, con la cabecera `titulos` en el de la derecha. */
const withHeader = () => twoGroups('titulos');

describe('<Dock>', () => {
  it('pinta con su componente el contenido de cada panel a la vista', () => {
    mountDock();

    expect(panelElement('mapa')?.textContent).toBe('Mapa');
    expect(panelElement('camara')?.textContent).toBe('Cámara 1');
    // El dock no crea el contenido de un panel hasta que se ve.
    expect(panelElement('lista')).toBeNull();
    expect(panelElement('mapa')?.firstElementChild?.className).toBe('dock-host');
  });

  it('pone sus clases y estilos en el contenedor del dock', () => {
    const { container, dock } = mountDock({ className: 'area', style: { height: 400 } });

    const element = /** @type {HTMLElement} */ (container.firstElementChild);
    expect(element.className).toBe('area');
    expect(element.style.height).toBe('400px');
    expect(dock.element.parentElement).toBe(element);
  });

  it('un nombre de componente que no está registrado enseña su hueco', () => {
    mountDock({ components: {} });

    expect(panelElement('mapa')?.querySelector('.dock-panel-missing')?.textContent).toBe('texto');
  });

  describe('ref', () => {
    it('entrega el dock del core desde el primer efecto de quien lo monta', () => {
      /** @type {(DockHandle | null)[]} */
      const seen = [];
      function App() {
        const ref = useRef(/** @type {DockHandle | null} */ (null));
        useEffect(() => {
          seen.push(ref.current);
        }, []);
        return h(Dock, { ref, defaultLayout: twoGroups(), components: { texto: Texto } });
      }

      render(h(App));

      expect(seen).toHaveLength(1);
      expect(seen[0]?.panels.map((panel) => panel.id)).toEqual(['mapa', 'lista', 'camara']);
    });

    it('una ref de función recibe el dock y, al desmontar, `null`', () => {
      const ref = vi.fn();
      const { unmount } = render(h(Dock, { ref, defaultLayout: twoGroups() }));

      const dock = ref.mock.lastCall?.[0];
      expect(dock.element.isConnected).toBe(true);

      unmount();
      expect(ref).toHaveBeenLastCalledWith(null);
      expect(dock.element.isConnected).toBe(false);
    });

    it('en StrictMode queda un solo dock, que es el de la ref', () => {
      const ref = vi.fn();
      const { container } = render(
        h(StrictMode, null, h(Dock, { ref, defaultLayout: twoGroups(), components: { texto: Texto } })),
      );
      /** @type {DockHandle} */
      const dock = ref.mock.lastCall?.[0];
      act(() => dock.layout(800, 600));

      expect(container.querySelectorAll('.dock-root')).toHaveLength(1);
      expect(container.querySelector('.dock-root')).toBe(dock.element);
      expect(panelElement('mapa')?.textContent).toBe('Mapa');
      // React monta, desmonta y vuelve a montar: el primer dock no se queda vivo.
      const docks = new Set(ref.mock.calls.map(([value]) => value).filter(Boolean));
      expect(docks.size).toBe(2);
      for (const other of docks) expect(other.element.isConnected).toBe(other === dock);
    });
  });

  describe('estado de los paneles', () => {
    it('un panel conserva su estado y su nodo al pasar a otro grupo', () => {
      const { dock } = mountDock({ components: { texto: Contador } });
      click(button('mapa'));
      click(button('mapa'));
      const node = button('mapa');
      expect(node.textContent).toBe('Mapa: 2');

      act(() => dock.movePanel('mapa', { groupId: 'der' }));

      expect(sketch(dock.model.state)).toBe('H[(lista*) >(camara mapa*)]');
      expect(button('mapa')).toBe(node);
      expect(node.textContent).toBe('Mapa: 2');
    });

    it('lo conserva también al pasar a una ventana que flota sobre el layout, y al volver', () => {
      const { dock } = mountDock({ components: { texto: Contador } });
      click(button('mapa'));
      const node = button('mapa');

      act(() => dock.movePanel('mapa', { position: 'window', bounds: { x: 40, y: 30, width: 300, height: 200 } }));

      expect(document.querySelector('.dock-window')).not.toBeNull();
      expect(button('mapa')).toBe(node);
      expect(node.textContent).toBe('Mapa: 1');
      expect(panelElement('mapa')?.style.left).toBe('40px');

      act(() => dock.movePanel('mapa', { groupId: 'der' }));

      expect(document.querySelector('.dock-window')).toBeNull();
      expect(button('mapa')).toBe(node);
      expect(node.textContent).toBe('Mapa: 1');
    });

    it('lo conserva mientras lo tapa un grupo maximizado, y cuando vuelve a verse', () => {
      const { dock } = mountDock({ components: { texto: Contador } });
      click(button('mapa'));
      const node = button('mapa');

      act(() => dock.maximizeGroup('der'));

      expect(panelElement('mapa')?.classList.contains('dock-panel-hidden')).toBe(true);
      expect(panelElement('camara')?.classList.contains('dock-panel-hidden')).toBe(false);
      expect(button('mapa')).toBe(node);

      act(() => dock.restoreGroup());

      expect(panelElement('mapa')?.classList.contains('dock-panel-hidden')).toBe(false);
      expect(button('mapa')).toBe(node);
      expect(node.textContent).toBe('Mapa: 1');
    });

    it('lo conserva detrás de otra pestaña y al cargar un layout que lo mantiene', () => {
      const { dock } = mountDock({ components: { texto: Contador } });
      click(button('mapa'));

      act(() => dock.setActivePanel('lista'));
      expect(panelElement('mapa')?.classList.contains('dock-panel-hidden')).toBe(true);
      expect(button('mapa').textContent).toBe('Mapa: 1');

      act(() => dock.fromJSON(dock.toJSON()));
      expect(button('mapa').textContent).toBe('Mapa: 1');
    });

    it('`panel` cambia con `updatePanel` y `visible` al cambiar de pestaña', () => {
      const { dock } = mountDock();
      const text = () => /** @type {HTMLElement} */ (panelElement('mapa')?.querySelector('.texto'));
      expect(text().dataset.visible).toBe('true');

      act(() => dock.updatePanel('mapa', { title: 'Plano' }));
      expect(text().textContent).toBe('Plano');

      act(() => dock.setActivePanel('lista'));
      expect(text().dataset.visible).toBe('false');
      expect(panelElement('lista')?.textContent).toBe('Lista');
    });

    it('pinta un panel nuevo en la misma tarea en que el dock lo crea, sin esperar a otra', async () => {
      const { dock } = mountDock();
      // Fuera de `act`, como llega un comando desde un evento del propio dock:
      // React decide por su cuenta cuándo pintar.
      /** @type {any} */ (globalThis).IS_REACT_ACT_ENVIRONMENT = false;
      try {
        dock.addPanel({ id: 'nuevo', component: 'texto', title: 'Nuevo' }, { position: 'right' });
        // El dock ya ha colocado el sitio; React aún no ha pintado en él.
        expect(panelElement('nuevo')?.textContent).toBe('');

        // Solo microtareas: terminan antes de que el navegador vuelva a dibujar.
        for (let tick = 0; tick < 3; tick++) await Promise.resolve();
        expect(panelElement('nuevo')?.textContent).toBe('Nuevo');
      } finally {
        /** @type {any} */ (globalThis).IS_REACT_ACT_ENVIRONMENT = true;
      }
    });

    it('cerrar un panel desmonta su componente', () => {
      const unmounted = vi.fn();
      function Efecto(/** @type {PanelProps} */ { panel }) {
        useEffect(() => () => unmounted(panel.id), [panel.id]);
        return h('p', null, panel.title);
      }
      const { dock } = mountDock({ components: { texto: Efecto } });

      act(() => dock.removePanel('camara'));

      expect(unmounted).toHaveBeenCalledExactlyOnceWith('camara');
      expect(panelElement('camara')).toBeNull();
    });

    it('desmontar `<Dock>` desmonta sus componentes y el dock', () => {
      const unmounted = vi.fn();
      function Efecto(/** @type {PanelProps} */ { panel }) {
        useEffect(() => () => unmounted(panel.id), [panel.id]);
        return h('p', null, panel.title);
      }
      const { dock, unmount } = mountDock({ components: { texto: Efecto } });

      unmount();

      expect(unmounted.mock.calls.flat().sort()).toEqual(['camara', 'mapa']);
      expect(dock.element.isConnected).toBe(false);
      expect(document.querySelector('.dock-root')).toBeNull();
    });

    it('otro objeto en `components` con el mismo componente no lo vuelve a montar', () => {
      const { update } = mountDock({ components: { texto: Contador } });
      click(button('mapa'));

      update({ components: { texto: Contador } });

      expect(button('mapa').textContent).toBe('Mapa: 1');
    });

    it('si el componente de un nombre cambia, los paneles pasan a pintarse con el nuevo', () => {
      const { update } = mountDock();

      update({ components: { texto: Contador } });

      expect(button('mapa').textContent).toBe('Mapa: 0');
    });
  });

  describe('en una ventana que se pinta fuera del dock', () => {
    /** Panel que apunta en `seen` cada documento que recibe, y cuenta sus pulsaciones. */
    const tracking = (/** @type {Document[]} */ seen) =>
      function Rastro(/** @type {PanelProps} */ { panel, ownerDocument }) {
        const [count, setCount] = useState(0);
        useEffect(() => {
          seen.push(ownerDocument);
        }, [ownerDocument]);
        return h('button', { className: 'contador', onClick: () => setCount(count + 1) }, `${panel.title}: ${count}`);
      };

    /**
     * Dock con `camara` en una ventana y un plugin que la pinta, cuando se
     * le pide, en otra ventana del navegador.
     *
     * @param {Document[]} seen
     */
    function mountWithWindow(seen) {
      /** @type {PluginContext | undefined} */
      let received;
      const mounted = mountDock({
        components: { texto: tracking(seen) },
        plugins: [(context) => void (received = context)],
      });
      const { dock } = mounted;
      act(() => dock.moveGroup('der', { position: 'window', bounds: { x: 40, y: 30, width: 300, height: 200 } }));

      const frame = document.body.appendChild(document.createElement('iframe'));
      const other = /** @type {Document} */ (frame.contentDocument);
      /** Saca la ventana a ese documento. */
      const popOut = () => {
        const context = /** @type {PluginContext} */ (received);
        const hosted = context.hostWindow(dock.windows[0].id, other.body.appendChild(other.createElement('div')));
        hosted.layout(500, 400);
        return hosted;
      };
      /** El botón del panel `camara`, esté en el documento que esté. */
      const cameraButton = () => {
        const where = other.querySelector('.contador') ? other : document;
        return /** @type {HTMLElement} */ (where.querySelector('.dock-panel[data-panel-id="camara"] button'));
      };
      return { ...mounted, other, popOut, cameraButton };
    }

    it('el componente de un panel recibe el documento en el que está', () => {
      /** @type {Document[]} */
      const seen = [];
      mountDock({ components: { texto: tracking(seen) } });

      expect(seen).toEqual([document, document]);
    });

    it('si el dock entero está en otro documento, recibe ese', () => {
      const frame = document.body.appendChild(document.createElement('iframe'));
      const other = /** @type {Document} */ (frame.contentDocument);
      /** @type {Document[]} */
      const seen = [];
      /** @type {DockHandle | null} */
      let handle = null;
      const ref = (/** @type {DockHandle | null} */ value) => void (handle = value);

      render(
        h(Dock, { ref, defaultLayout: twoGroups(), components: { texto: tracking(seen) } }),
        other.body.appendChild(other.createElement('div')),
      );
      act(() => /** @type {DockHandle | null} */ (handle)?.layout(800, 600));

      expect(seen).toEqual([other, other]);
    });

    it('al salir su ventana a otro documento recibe el nuevo, sin desmontarse ni perder su estado', () => {
      /** @type {Document[]} */
      const seen = [];
      const { other, popOut, cameraButton } = mountWithWindow(seen);
      click(cameraButton());
      const node = cameraButton();
      seen.length = 0;

      act(() => void popOut());

      expect(node.ownerDocument).toBe(other);
      expect(cameraButton()).toBe(node);
      expect(node.textContent).toBe('Cámara 1: 1');
      // Solo lo recibe el panel que ha cambiado de documento.
      expect(seen).toEqual([other]);
    });

    it('sus eventos siguen llegando a React en el otro documento', () => {
      const { popOut, cameraButton } = mountWithWindow([]);
      act(() => void popOut());

      click(cameraButton());
      click(cameraButton());

      expect(cameraButton().textContent).toBe('Cámara 1: 2');
    });

    it('al volver al dock recibe otra vez el de la página', () => {
      /** @type {Document[]} */
      const seen = [];
      const { popOut, cameraButton } = mountWithWindow(seen);
      /** @type {ReturnType<typeof popOut> | undefined} */
      let hosted;
      act(() => void (hosted = popOut()));
      click(cameraButton());
      const node = cameraButton();
      seen.length = 0;

      act(() => hosted?.dispose());

      expect(node.ownerDocument).toBe(document);
      expect(node.textContent).toBe('Cámara 1: 1');
      expect(seen).toEqual([document]);
    });

    it('una cabecera propia se monta de nuevo en el otro documento', () => {
      /** @type {Document[]} */
      const mountedIn = [];
      function Cabecera(/** @type {HeaderProps} */ { group }) {
        const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
        useEffect(() => {
          if (ref.current) mountedIn.push(ref.current.ownerDocument);
        }, []);
        return h('div', { ref, className: 'titulos' }, group.id);
      }
      /** @type {PluginContext | undefined} */
      let received;
      const { dock } = mountDock({
        defaultLayout: withHeader(),
        headers: { titulos: Cabecera },
        plugins: [(context) => void (received = context)],
      });
      act(() => dock.moveGroup('der', { position: 'window', bounds: { x: 40, y: 30, width: 300, height: 200 } }));
      const frame = document.body.appendChild(document.createElement('iframe'));
      const other = /** @type {Document} */ (frame.contentDocument);
      mountedIn.length = 0;

      act(() => {
        const context = /** @type {PluginContext} */ (received);
        context.hostWindow(dock.windows[0].id, other.body.appendChild(other.createElement('div'))).layout(500, 400);
      });

      expect(mountedIn).toEqual([other]);
      expect(other.querySelector('.titulos')?.textContent).toBe('der');
      expect(document.querySelector('.titulos')).toBeNull();
    });
  });

  describe('árbol de React', () => {
    it('el contexto de la aplicación llega a los paneles', () => {
      const Tema = createContext('claro');
      function Lector() {
        return h('p', null, useContext(Tema));
      }

      render(
        h(
          Tema.Provider,
          { value: 'oscuro' },
          h(Dock, {
            ref: (/** @type {DockHandle | null} */ dock) => dock?.layout(800, 600),
            defaultLayout: twoGroups(),
            components: { texto: Lector },
          }),
        ),
      );

      expect(panelElement('mapa')?.textContent).toBe('oscuro');
    });

    it('`useDock` devuelve el dock dentro de un panel y de una cabecera', () => {
      /** @type {DockHandle[]} */
      const seen = [];
      function Espia() {
        seen.push(useDock());
        return null;
      }
      const { dock } = mountDock({
        defaultLayout: withHeader(),
        components: { texto: Espia },
        headers: { titulos: Espia },
      });

      expect(seen.length).toBeGreaterThanOrEqual(3);
      expect(new Set(seen)).toEqual(new Set([dock]));
    });

    it('un componente que falla enseña su hueco y avisa a `onError`, sin afectar al resto', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('panel roto');
      function Fragil(/** @type {PanelProps} */ { panel }) {
        if (panel.id === 'camara') throw error;
        return h('p', null, panel.title);
      }
      const onError = vi.fn();

      mountDock({ components: { texto: Fragil }, onError });

      expect(onError).toHaveBeenCalledWith(error);
      expect(panelElement('camara')?.querySelector('.dock-panel-missing')?.textContent).toBe('texto');
      expect(panelElement('mapa')?.textContent).toBe('Mapa');
    });

    it('un componente cargado con `lazy` deja vacío su panel hasta que llega, y no el dock', async () => {
      /** @typedef {{ default: typeof Texto }} Module */
      /** @type {(module: Module) => void} */
      let load = () => {};
      /** @type {Promise<Module>} */
      const loading = new Promise((resolve) => {
        load = resolve;
      });
      const Perezoso = lazy(() => loading);
      function Elige(/** @type {PanelProps} */ props) {
        return h(props.panel.id === 'camara' ? Perezoso : Texto, props);
      }

      mountDock({ components: { texto: Elige } });
      expect(panelElement('mapa')?.textContent).toBe('Mapa');
      expect(panelElement('camara')?.textContent).toBe('');

      await act(async () => load({ default: Texto }));
      expect(panelElement('camara')?.textContent).toBe('Cámara 1');
    });

    it('un `defaultLayout` que no es válido lanza al montar y no deja nada en el DOM', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const onError = vi.fn();

      const { container } = render(
        h(Catch, { onError }, h(Dock, { defaultLayout: /** @type {any} */ ({ version: 99, root: null }) })),
      );

      expect(onError.mock.calls[0][0]).toBeInstanceOf(LayoutError);
      expect(container.innerHTML).toBe('');
    });
  });

  describe('cabeceras', () => {
    it('pinta una cabecera propia con su grupo y la mantiene al día', () => {
      const { dock } = mountDock({ defaultLayout: withHeader(), headers: { titulos: Titulos } });
      const header = () => document.querySelector('.dock-group-header .titulos');
      expect(header()?.textContent).toBe('[Cámara 1]');
      expect(header()?.parentElement?.className).toBe('dock-host');

      act(() => {
        dock.addPanel({ id: 'eventos', component: 'texto', title: 'Eventos' }, { groupId: 'der' });
      });
      expect(header()?.textContent).toBe('Cámara 1 [Eventos]');

      act(() => dock.updateGroup('der', { header: 'tabs' }));
      expect(header()).toBeNull();
    });

    it('con `swap`, lo que se suelta en el grupo se intercambia con lo que tiene', () => {
      const { dock, update } = mountDock({ defaultLayout: withHeader(), headers: { titulos: Titulos } });

      dragTo(tab('lista'), [550, 300]);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)]');

      act(() => dock.movePanel('lista', { groupId: 'izq' }));
      update({ headers: { titulos: { component: Titulos, swap: true } } });
      dragTo(tab('lista'), [550, 300]);
      expect(sketch(dock.model.state)).toBe('H[(mapa camara*) >(lista*)]');
    });

    it('arrastrarla mueve el grupo, salvo que su `onPointerDown` lo evite', () => {
      function Barra() {
        /** @param {{ preventDefault: () => void }} event */
        const keep = (event) => event.preventDefault();
        return h(
          'div',
          { className: 'barra' },
          h('span', { className: 'asa' }, 'Cámara'),
          h('span', { className: 'fija', onPointerDown: keep }, 'Fija'),
        );
      }
      const { dock } = mountDock({ defaultLayout: withHeader(), headers: { titulos: Barra } });
      const startDrag = vi.spyOn(dock, 'startDrag');
      const find = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));

      pointer(find('.barra .fija'), 'pointerdown');
      expect(startDrag).not.toHaveBeenCalled();

      pointer(find('.barra .asa'), 'pointerdown');
      expect(startDrag).toHaveBeenCalledExactlyOnceWith(expect.anything(), { groupId: 'der' });
    });
  });

  describe('props que cambian', () => {
    it('`locked` y `dragAndDrop` se aplican al dock', () => {
      const { dock, update } = mountDock({ locked: true, dragAndDrop: false });
      expect(dock.locked).toBe(true);
      expect(dock.dragAndDrop).toBe(false);

      update({ locked: false, dragAndDrop: undefined });
      expect(dock.locked).toBe(false);
      expect(dock.dragAndDrop).toBe(true);
    });

    it('`plugins` instala los plugins del dock al montar, y se liberan al desmontar', () => {
      const dispose = vi.fn();
      const plugin = vi.fn(() => ({ dispose }));

      const { dock, update, unmount } = mountDock({ plugins: [plugin] });
      update({ plugins: [plugin, plugin] });

      expect(plugin).toHaveBeenCalledTimes(1);
      expect(plugin).toHaveBeenCalledWith(expect.objectContaining({ dock }));

      unmount();
      expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('`canDrop` es siempre la última función', () => {
      const { dock, update } = mountDock({ canDrop: () => false });

      dragTo(tab('lista'), [550, 560]);
      // Pulsar la pestaña la ha puesto a la vista; el panel no se ha movido.
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');

      update({ canDrop: () => true });
      dragTo(tab('lista'), [550, 560]);
      expect(sketch(dock.model.state)).toBe('H[(mapa*) V[(camara*) >(lista*)]]');

      update({ canDrop: undefined });
      dragTo(tab('lista'), [60, 300]);
      expect(sketch(dock.model.state)).toBe('H[>(lista*) (mapa*) (camara*)]');
    });

    it('los eventos llaman a la última función de cada prop', () => {
      const first = vi.fn();
      const onAddPanel = vi.fn();
      const onRemovePanel = vi.fn();
      const onActivePanelChange = vi.fn();
      const onLayoutChange = vi.fn();
      const { dock, update } = mountDock({ onLayoutChange: first });

      update({ onAddPanel, onRemovePanel, onActivePanelChange, onLayoutChange });
      act(() => {
        dock.addPanel({ id: 'eventos', component: 'texto', title: 'Eventos' });
      });
      act(() => dock.removePanel('camara'));

      expect(first).not.toHaveBeenCalled();
      expect(onAddPanel).toHaveBeenCalledExactlyOnceWith({ panel: expect.objectContaining({ id: 'eventos' }) });
      expect(onRemovePanel).toHaveBeenCalledExactlyOnceWith({ panel: expect.objectContaining({ id: 'camara' }) });
      expect(onActivePanelChange).toHaveBeenCalledWith({
        panel: expect.objectContaining({ id: 'eventos' }),
        previous: expect.objectContaining({ id: 'mapa' }),
      });
      expect(onLayoutChange).toHaveBeenCalledTimes(2);
      expect(onLayoutChange.mock.calls[1][0].command).toEqual({ type: 'removePanel', panelId: 'camara' });
    });

    it('un callback o un `canDrop` que fallan avisan a `onError` y no dejan el dock a medias', () => {
      const broken = new Error('callback roto');
      const refused = new Error('canDrop roto');
      const onError = vi.fn();
      const { dock } = mountDock({
        onError,
        onLayoutChange: () => {
          throw broken;
        },
        canDrop: () => {
          throw refused;
        },
      });

      act(() => dock.removePanel('camara'));
      expect(onError).toHaveBeenCalledExactlyOnceWith(broken);
      expect(sketch(dock.model.state)).toBe('>(mapa* lista)');
      expect(panelElement('camara')).toBeNull();

      act(() => {
        dock.addPanel({ id: 'camara', component: 'texto', title: 'Cámara 1' }, { position: 'right' });
      });
      onError.mockClear();
      dragTo(tab('lista'), [550, 300]);
      expect(onError).toHaveBeenCalledWith(refused);
      expect(sketch(dock.model.state)).toBe('H[>(mapa lista*) (camara*)]');
    });
  });
});

describe('<Dock>: lo que cambia después de montar', () => {
  it('un componente que se registra más tarde pinta los paneles que enseñaban su hueco, sin montar el dock de nuevo', () => {
    const { dock, update } = mountDock({ components: {} });
    expect(panelElement('mapa')?.querySelector('.dock-panel-missing')?.textContent).toBe('texto');

    update({ components: { texto: Texto } });

    expect(panelElement('mapa')?.textContent).toBe('Mapa');
    expect(panelElement('mapa')?.querySelector('.dock-panel-missing')).toBeNull();
    expect(document.querySelector('.dock-root')).toBe(dock.element);
  });

  it('y el que se quita vuelve a enseñar su hueco', () => {
    const { update } = mountDock();

    update({ components: {} });

    expect(panelElement('mapa')?.querySelector('.dock-panel-missing')?.textContent).toBe('texto');
  });

  it('una cabecera que se registra más tarde vale para los grupos que la pidan desde entonces', () => {
    const { dock, update } = mountDock();

    update({ headers: { titulos: Titulos } });
    act(() => dock.updateGroup('der', { header: 'titulos' }));

    expect(document.querySelector('.titulos')?.textContent).toBe('[Cámara 1]');
  });

  it('`minimumGroupWidth` y `minimumGroupHeight` se pueden cambiar', () => {
    const { dock, update } = mountDock();
    expect(dock.minimumSize).toEqual({ width: 200, height: 80 });

    update({ minimumGroupWidth: 240, minimumGroupHeight: 120 });

    expect(dock.minimumSize).toEqual({ width: 480, height: 120 });

    // Al quitar la prop vuelven los de siempre.
    update({ minimumGroupWidth: undefined, minimumGroupHeight: undefined });
    expect(dock.minimumSize).toEqual({ width: 200, height: 80 });
  });
});

describe('<Dock>: `usePanelSize`', () => {
  /** Cuántas veces se ha pintado cada panel. @type {Record<string, number>} */
  let paints = {};
  function Medido(/** @type {PanelProps} */ { panel }) {
    const { width, height } = usePanelSize();
    paints[panel.id] = (paints[panel.id] ?? 0) + 1;
    return h('p', { className: 'medido' }, `${width} × ${height}`);
  }
  function Fijo(/** @type {PanelProps} */ { panel }) {
    paints[panel.id] = (paints[panel.id] ?? 0) + 1;
    return h('p', null, panel.title);
  }
  const layout = () => {
    const base = twoGroups();
    return { ...base, root: JSON.parse(JSON.stringify(base.root).replace('"id":"mapa","component":"texto"', '"id":"mapa","component":"medido"')) };
  };

  it('da el tamaño del panel, y lo sigue', () => {
    paints = {};
    const { dock } = mountDock({ defaultLayout: layout(), components: { medido: Medido, texto: Fijo } });

    expect(panelElement('mapa')?.textContent).toBe('300 × 600');

    act(() => dock.layout(1000, 500));

    expect(panelElement('mapa')?.textContent).toBe('375 × 500');
  });

  it('al cambiar de tamaño solo se vuelve a pintar quien lo lee', () => {
    paints = {};
    const { dock } = mountDock({ defaultLayout: layout(), components: { medido: Medido, texto: Fijo } });
    const before = { ...paints };

    act(() => dock.layout(1000, 500));

    expect(paints.mapa).toBeGreaterThan(before.mapa);
    expect(paints.camara).toBe(before.camara);
  });

  it('fuera de un panel avisa de que no puede', () => {
    function Suelto() {
      usePanelSize();
      return null;
    }
    const onError = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(h(Catch, { onError }, h(Suelto)));

    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: expect.stringContaining('usePanelSize') }),
    );
  });
});

describe('<Dock>: la prop `layout`', () => {
  /** `(solo*)`. @returns {import('@chinampa/core').LayoutInput} */
  const single = () => ({
    version: 1,
    root: { type: 'group', id: 'g', panels: [{ id: 'solo', component: 'texto', title: 'Solo' }] },
  });

  it('al montar es el layout con el que empieza el dock', () => {
    const onLayoutChange = vi.fn();
    const { dock } = mountDock({ defaultLayout: undefined, layout: single(), onLayoutChange });

    expect(sketch(dock.model.state)).toBe('>(solo*)');
    expect(onLayoutChange).not.toHaveBeenCalled();
  });

  it('cuando pasa a ser otro, el dock lo carga', () => {
    const { dock, update } = mountDock({ defaultLayout: undefined, layout: single() });

    update({ layout: twoGroups() });

    expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)]');
    expect(panelElement('mapa')?.textContent).toBe('Mapa');
  });

  it('el mismo objeto en otro pintado no carga nada', () => {
    const onLayoutChange = vi.fn();
    const layout = single();
    const { dock, update } = mountDock({ defaultLayout: undefined, layout, onLayoutChange });
    act(() => dock.addPanel({ id: 'otro', component: 'texto' }));
    onLayoutChange.mockClear();

    update({ layout, className: 'otra' });

    expect(onLayoutChange).not.toHaveBeenCalled();
    expect(dock.findPanel('otro')).toBeDefined();
  });

  it('lo que el dock dice en `onLayoutChange` puede volver por la prop sin que nada dé vueltas', () => {
    const onLayoutChange = vi.fn();
    /** @type {DockHandle | null} */
    let handle = null;
    function App() {
      const ref = useRef(/** @type {DockHandle | null} */ (null));
      const [layout, setLayout] = useState(/** @type {import('@chinampa/core').LayoutInput} */ (twoGroups()));
      useEffect(() => {
        handle = ref.current;
      });
      return h(Dock, {
        ref,
        layout,
        components: { texto: Texto },
        onLayoutChange: (change) => {
          onLayoutChange(change);
          if (ref.current) setLayout(ref.current.toJSON());
        },
      });
    }
    render(h(App));
    const dock = /** @type {DockHandle} */ (/** @type {unknown} */ (handle));
    act(() => dock.layout(800, 600));

    act(() => dock.removePanel('lista'));

    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(sketch(dock.model.state)).toBe('H[>(mapa*) (camara*)]');

    act(() => dock.setActivePanel('camara'));
    expect(onLayoutChange).toHaveBeenCalledTimes(2);
  });

  it('un layout que no vale va a `onError`, y el dock se queda como estaba', () => {
    const onError = vi.fn();
    const { dock, update } = mountDock({ defaultLayout: undefined, layout: single(), onError });

    update({ layout: /** @type {any} */ ({ version: 1, root: { type: 'nada' } }) });

    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(LayoutError));
    expect(sketch(dock.model.state)).toBe('>(solo*)');
  });

  it('sin ella manda `defaultLayout`, que solo se lee al montar', () => {
    const { dock, update } = mountDock();

    update({ defaultLayout: single() });

    expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)]');
  });
});

describe('<Dock>: hidratación', () => {
  it('lo que pintó el servidor se hidrata sin avisos, y el dock se monta en su contenedor', () => {
    const element = () => h(Dock, { className: 'area', defaultLayout: twoGroups(), components: { texto: Texto } });
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(element());
    const server = container.firstElementChild;
    expect(container.innerHTML).toBe('<div class="area"></div>');
    const onRecoverableError = vi.fn();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    /** @type {import('react-dom/client').Root | undefined} */
    let root;
    act(() => {
      root = hydrateRoot(container, element(), { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    // El mismo nodo que llegó del servidor, ahora con el dock dentro.
    expect(container.firstElementChild).toBe(server);
    expect(server?.querySelector('.dock-root')).not.toBeNull();
    expect(server?.querySelectorAll('.dock-tab')).toHaveLength(3);

    act(() => root?.unmount());
  });
});
