import { BusError, getMaximizedGroup, getPanels } from '@chinampa/core';
import { act, createElement as h, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dock } from './dock.js';
import { useActivePanel, useBusEvent, useBusHandler, useDock, useLayoutState } from './hooks.js';
import { Catch, Texto, cleanup, mountDock, panelElement, render, twoGroups } from './testing.js';

/** @typedef {import('@chinampa/core').LayoutState} LayoutState */
/** @typedef {import('./context.js').DockHandle} DockHandle */
/** @typedef {import('./dock.js').HeaderProps} HeaderProps */
/** @typedef {import('./dock.js').PanelProps} PanelProps */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Barra de fuera del dock, como la tendría una aplicación: guarda el dock que
 * le da la `ref` y lee de él.
 *
 * @param {{ children: (dock: DockHandle | null) => import('react').ReactNode }} props
 */
function App({ children }) {
  const [dock, setDock] = useState(/** @type {DockHandle | null} */ (null));
  return h(
    'div',
    null,
    h('output', null, children(dock)),
    h(Dock, { ref: setDock, defaultLayout: twoGroups(), components: { texto: Texto } }),
  );
}

/** @param {(dock: DockHandle | null) => import('react').ReactNode} children */
function mountApp(children) {
  /** @type {DockHandle | null} */
  let dock = null;
  render(
    h(App, {
      children: (current) => {
        dock = current;
        return children(current);
      },
    }),
  );
  const output = /** @type {HTMLElement} */ (document.querySelector('output'));
  return { dock: /** @type {DockHandle} */ (/** @type {unknown} */ (dock)), output };
}

describe('useDock', () => {
  it('fuera de un `<Dock>` lanza', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    function Fuera() {
      useDock();
      return null;
    }

    render(h(Catch, { onError }, h(Fuera)));

    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0][0].message).toContain('useDock');
  });
});

describe('useLayoutState', () => {
  it('fuera del dock lee el que se le pasa, y un layout vacío mientras no lo hay', () => {
    /** @type {string[]} */
    const seen = [];
    function Titulos(/** @type {{ dock: DockHandle | null }} */ { dock }) {
      const titles = useLayoutState(getPanels, dock)
        .map((panel) => panel.title)
        .join(', ');
      seen.push(titles);
      return titles;
    }

    const { dock, output } = mountApp((current) => h(Titulos, { dock: current }));
    expect(seen[0]).toBe('');
    expect(output.textContent).toBe('Mapa, Lista, Cámara 1');

    act(() => dock.removePanel('lista'));
    expect(output.textContent).toBe('Mapa, Cámara 1');
  });

  it('dentro de un panel lee su dock, y sin `select` devuelve el estado entero', () => {
    function Foco() {
      return useLayoutState().activeGroupId;
    }
    const { dock } = mountDock({ components: { texto: Foco } });
    expect(panelElement('camara')?.textContent).toBe('izq');

    act(() => dock.setActiveGroup('der'));
    expect(panelElement('camara')?.textContent).toBe('der');
  });

  it('solo vuelve a pintar si lo que devuelve `select` es otro', () => {
    let renders = 0;
    function Cuenta(/** @type {{ dock: DockHandle | null }} */ { dock }) {
      // Función nueva y array nuevo en cada llamada: es el caso que más cuesta.
      const panels = useLayoutState((state) => getPanels(state), dock);
      renders++;
      return panels.length;
    }
    const { dock, output } = mountApp((current) => h(Cuenta, { dock: current }));
    const before = renders;

    // Cambia el layout, pero no sus paneles.
    act(() => dock.setActiveGroup('der'));
    act(() => dock.updateGroup('der', { minimumWidth: 120 }));
    expect(renders).toBe(before);

    act(() => dock.removePanel('lista'));
    expect(renders).toBe(before + 1);
    expect(output.textContent).toBe('2');
  });

  it('con `getMaximizedGroup` sigue al grupo maximizado, fuera del dock y en una cabecera', () => {
    function Maximizado(/** @type {{ dock: DockHandle | null }} */ { dock }) {
      return useLayoutState(getMaximizedGroup, dock)?.id ?? 'ninguno';
    }
    function Cabecera(/** @type {HeaderProps} */ { group }) {
      const maximized = useLayoutState((state) => state.maximizedGroupId === group.id);
      return h('div', { className: `cabecera-${group.id}` }, maximized ? 'maximizado' : 'en su sitio');
    }
    /** @type {DockHandle | null} */
    let dock = null;
    function Barra() {
      const [current, setCurrent] = useState(/** @type {DockHandle | null} */ (null));
      dock = current;
      return h(
        'div',
        null,
        h('output', null, h(Maximizado, { dock: current })),
        h(Dock, {
          ref: setCurrent,
          defaultLayout: twoGroups('propia'),
          components: { texto: Texto },
          headers: { propia: Cabecera },
        }),
      );
    }
    render(h(Barra));
    const handle = /** @type {DockHandle} */ (/** @type {unknown} */ (dock));
    const output = /** @type {HTMLElement} */ (document.querySelector('output'));
    const header = () => document.querySelector('.cabecera-der')?.textContent;
    expect(output.textContent).toBe('ninguno');
    expect(header()).toBe('en su sitio');

    act(() => handle.maximizeGroup('der'));
    expect(output.textContent).toBe('der');
    expect(header()).toBe('maximizado');

    act(() => handle.restoreGroup());
    expect(output.textContent).toBe('ninguno');
    expect(header()).toBe('en su sitio');
  });

  it('`useActivePanel` sigue al panel activo', () => {
    function Activo(/** @type {{ dock: DockHandle | null }} */ { dock }) {
      return useActivePanel(dock)?.title ?? 'ninguno';
    }
    const { dock, output } = mountApp((current) => h(Activo, { dock: current }));
    expect(output.textContent).toBe('Mapa');

    act(() => dock.setActivePanel('camara'));
    expect(output.textContent).toBe('Cámara 1');

    act(() => dock.fromJSON({ version: 1, root: null }));
    expect(output.textContent).toBe('ninguno');
  });
});

describe('bus', () => {
  it('`useBusEvent` escucha mientras el panel existe, con la última función', () => {
    function Oyente(/** @type {PanelProps} */ { panel }) {
      const [heard, setHeard] = useState('nada');
      // Función nueva en cada pintado, que además depende del estado.
      useBusEvent('aviso', (payload) => setHeard(`${heard} > ${payload}`));
      return h('p', null, `${panel.id}: ${heard}`);
    }
    const { dock } = mountDock({ components: { texto: Oyente } });
    const listeners = vi.fn();
    dock.bus.on('aviso', listeners);

    act(() => dock.bus.emit('aviso', 'uno'));
    act(() => dock.bus.emit('aviso', 'dos'));
    expect(panelElement('mapa')?.textContent).toBe('mapa: nada > uno > dos');
    expect(panelElement('camara')?.textContent).toBe('camara: nada > uno > dos');

    act(() => dock.removePanel('camara'));
    act(() => dock.removePanel('mapa'));
    // Solo queda `lista`, que se acaba de crear.
    act(() => dock.bus.emit('aviso', 'tres'));
    expect(panelElement('lista')?.textContent).toBe('lista: nada > tres');
    expect(listeners).toHaveBeenCalledTimes(3);
  });

  it('`useBusHandler` atiende las peticiones mientras el componente está montado', async () => {
    function Calculadora(/** @type {{ dock: DockHandle | null, factor: number }} */ { dock, factor }) {
      useBusHandler('multiplicar', (/** @type {number} */ value) => value * factor, dock);
      return null;
    }
    /** @type {(factor: number | null) => void} */
    let setFactor = () => {};
    function Marco(/** @type {{ dock: DockHandle | null }} */ { dock }) {
      const [factor, set] = useState(/** @type {number | null} */ (2));
      setFactor = set;
      return factor === null ? null : h(Calculadora, { dock, factor });
    }
    const { dock } = mountApp((current) => h(Marco, { dock: current }));

    await expect(dock.bus.request('multiplicar', 21)).resolves.toBe(42);

    act(() => setFactor(3));
    await expect(dock.bus.request('multiplicar', 21)).resolves.toBe(63);

    act(() => setFactor(null));
    await expect(dock.bus.request('multiplicar', 21)).rejects.toBeInstanceOf(BusError);
  });
});
