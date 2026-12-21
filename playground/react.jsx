import { getMaximizedGroup, getPanels } from '@chinampa/core';
import { floating } from '@chinampa/core/floating';
import { keyboard } from '@chinampa/core/keyboard';
import { maximize } from '@chinampa/core/maximize';
import { popout } from '@chinampa/core/popout';
import '@chinampa/core/styles.css';
import { Dock, useActivePanel, useBusEvent, useDock, useLayoutState, usePanelSize } from '@chinampa/react';
import { StrictMode, createContext, useContext, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

/** @typedef {import('@chinampa/core').LayoutInput} LayoutInput */
/** @typedef {import('@chinampa/react').DockHandle} DockHandle */
/** @typedef {import('@chinampa/react').HeaderProps} HeaderProps */
/** @typedef {import('@chinampa/react').PanelProps} PanelProps */

/**
 * Estado de la aplicación que vive fuera del dock. Los paneles lo leen como
 * cualquier otro componente: están dentro del mismo árbol de React.
 */
const Tema = createContext('claro');

/** @type {LayoutInput} */
const LAYOUT = {
  version: 1,
  root: {
    type: 'branch',
    id: 'columnas',
    orientation: 'horizontal',
    sizes: [260, 520, 340],
    children: [
      {
        type: 'group',
        id: 'notas',
        panels: [
          { id: 'p-notas', title: 'Notas', component: 'contador' },
          { id: 'p-tareas', title: 'Tareas', component: 'contador' },
        ],
      },
      {
        type: 'branch',
        id: 'centro',
        orientation: 'vertical',
        sizes: [360, 240],
        children: [
          { type: 'group', id: 'mapa', panels: [{ id: 'p-mapa', title: 'Mapa', component: 'mapa' }] },
          { type: 'group', id: 'aviso', panels: [{ id: 'p-aviso', title: 'Aviso', component: 'direccion' }] },
        ],
      },
      {
        type: 'branch',
        id: 'camaras',
        orientation: 'vertical',
        children: [
          {
            type: 'group',
            id: 'cam-1',
            header: 'camara',
            panels: [{ id: 'p-cam-1', title: 'Cámara 1', component: 'camara' }],
          },
          {
            type: 'group',
            id: 'cam-2',
            header: 'camara',
            panels: [{ id: 'p-cam-2', title: 'Cámara 2', component: 'camara' }],
          },
        ],
      },
    ],
  },
};

/**
 * Panel con estado propio: lo que lleva contado sigue ahí después de moverlo
 * a otro grupo, de dejarlo detrás de otra pestaña o de sacarlo a una ventana
 * popout. `ownerDocument` es el documento en el que está pintado.
 *
 * @param {PanelProps} props
 */
function Contador({ panel, visible, ownerDocument }) {
  const [count, setCount] = useState(0);
  const tema = useContext(Tema);

  return (
    <div className="demo-content" data-theme={tema}>
      <strong>{panel.title}</strong>
      <button type="button" data-testid="count" onClick={() => setCount(count + 1)}>
        Pulsado {count} veces
      </button>
      <span className="demo-note" data-testid="note">
        Tema {tema} · {visible ? 'a la vista' : 'oculto'}
        {ownerDocument === document ? '' : ' · en otra ventana'}
      </span>
    </div>
  );
}

/** Puntos que "elige" el mapa, uno detrás de otro. */
const PUNTOS = ['Av. Insurgentes Sur 1602', 'Calz. de Tlalpan 3465', 'Eje Central 13'];

/**
 * El mapa avisa por el bus del punto elegido: no sabe quién lo escucha. Y
 * lee su tamaño, como haría para dárselo a un canvas.
 */
function Mapa() {
  const dock = useDock();
  const [picks, setPicks] = useState(0);
  const tema = useContext(Tema);
  const { width, height } = usePanelSize();

  const pick = () => {
    dock.bus.emit('mapa:punto', { direccion: PUNTOS[picks % PUNTOS.length] });
    setPicks(picks + 1);
  };

  return (
    <div className="demo-content" data-theme={tema}>
      <button type="button" data-testid="pick" onClick={pick}>
        Elegir un punto en el mapa
      </button>
      <span className="demo-note">Puntos elegidos: {picks}</span>
      <span className="demo-note" data-testid="size">
        {width} × {height}
      </span>
    </div>
  );
}

/** El formulario escucha el aviso del mapa y rellena su campo. */
function Direccion() {
  const [direccion, setDireccion] = useState('');
  const tema = useContext(Tema);
  useBusEvent('mapa:punto', (punto) => setDireccion(punto.direccion));

  return (
    <label className="demo-content" data-theme={tema}>
      Dirección del aviso
      <input
        data-testid="address"
        value={direccion}
        placeholder="Elige un punto en el mapa"
        onChange={(event) => setDireccion(event.target.value)}
      />
    </label>
  );
}

const CAMERA_PAGE = `<!doctype html>
  <body style="display:grid;place-items:center;height:100vh;margin:0;font:13px system-ui;text-align:center;color:#e6edf3;background:#0d1117">
    <div>Cargado a las <b id="loaded"></b><br />Lleva <b id="alive">0</b> s sin recargarse</div>
    <script>
      const start = Date.now();
      document.getElementById('loaded').textContent = new Date().toLocaleTimeString();
      setInterval(() => {
        document.getElementById('alive').textContent = Math.round((Date.now() - start) / 1000);
      }, 1000);
    </script>
  </body>`;

/**
 * Cámara: un iframe que enseña cuándo se cargó, y encima un asa para
 * arrastrarla desde el contenido.
 *
 * @param {PanelProps} props
 */
function Camara({ panel, dock }) {
  return (
    <div className="demo-camera">
      <iframe title={panel.title} srcDoc={CAMERA_PAGE} />
      <div
        className="demo-grip"
        title="Arrastrar"
        onPointerDown={(event) => dock.startDrag(event.nativeEvent, { panelId: panel.id })}
      >
        ⠿
      </div>
    </div>
  );
}

/**
 * Cabecera propia de una cámara: su nombre, un botón que la maximiza y otro
 * que la cierra. Un doble clic en ella también la maximiza.
 *
 * @param {HeaderProps} props
 */
function CabeceraCamara({ group, dock }) {
  const active = group.panels.find((panel) => panel.id === group.activePanelId);
  // Qué grupo está maximizado es parte del estado del layout.
  const maximized = useLayoutState((state) => state.maximizedGroupId === group.id);

  return (
    <div className="demo-camera-header">
      <span className="demo-camera-title">{active?.title}</span>
      <button
        type="button"
        data-testid="camera-maximize"
        aria-pressed={maximized}
        title={maximized ? 'Devolver a su sitio' : 'Maximizar'}
        onClick={() => (maximized ? dock.restoreGroup() : dock.maximizeGroup(group.id))}
      >
        {maximized ? '❐' : '□'}
      </button>
      <button type="button" title={dock.labels.close} onClick={() => dock.removeGroup(group.id)}>
        ×
      </button>
    </div>
  );
}

const COMPONENTS = { contador: Contador, mapa: Mapa, direccion: Direccion, camara: Camara };
// No deja elegir entre varios paneles, así que su grupo intercambia.
const HEADERS = { camara: { component: CabeceraCamara, swap: true } };

// Ventanas flotantes, maximizar con doble clic en la cabecera, atajos de
// teclado para mover los paneles sin el puntero y ventanas popout para
// sacarlos a otra ventana del navegador. Los plugins se leen al montar el
// dock.
const PLUGINS = [floating(), maximize(), keyboard(), popout()];

/**
 * Lo que la barra dice del layout. Está fuera del dock: lo lee del que le da
 * la `ref` de `<Dock>`.
 *
 * @param {{ dock: DockHandle | null }} props
 */
function Estado({ dock }) {
  const panels = useLayoutState(getPanels, dock);
  const active = useActivePanel(dock);
  const maximized = useLayoutState(getMaximizedGroup, dock);

  return (
    <output className="demo-status" data-testid="status">
      {panels.length} paneles · activo: {active?.title ?? 'ninguno'}
      {maximized ? ' (maximizado)' : ''}
    </output>
  );
}

/**
 * Botón de la barra que maximiza el grupo activo o lo devuelve a su sitio.
 *
 * @param {{ dock: DockHandle | null }} props
 */
function Maximizar({ dock }) {
  const maximized = useLayoutState(getMaximizedGroup, dock);

  const toggle = () => {
    const group = dock?.activeGroup;
    if (maximized) dock?.restoreGroup();
    else if (group) dock?.maximizeGroup(group.id);
  };

  return (
    <button
      type="button"
      data-testid="maximize"
      aria-pressed={maximized !== undefined}
      onClick={toggle}
      title="Darle todo el dock al grupo activo, o devolverlo a su sitio. También: doble clic en su cabecera"
    >
      Maximizar
    </button>
  );
}

function App() {
  const [dock, setDock] = useState(/** @type {DockHandle | null} */ (null));
  const [tema, setTema] = useState('claro');
  const [locked, setLocked] = useState(false);
  const [changes, setChanges] = useState(0);
  const [cameras, setCameras] = useState(2);

  // Para los tests e2e y para trastear desde la consola.
  useEffect(() => {
    Object.assign(window, { chinampa: dock ? { dock, model: dock.model } : undefined });
  }, [dock]);

  const addCounter = () => {
    dock?.addPanel({ title: 'Contador', component: 'contador' }, { groupId: 'notas' });
  };

  const float = () => {
    const group = dock?.activeGroup;
    if (group) dock?.moveGroup(group.id, { position: 'window' });
  };

  const popOut = () => {
    const group = dock?.activeGroup;
    // Las medidas de una popout son de pantalla.
    const bounds = { x: window.screenX + 80, y: window.screenY + 120, width: 640, height: 420 };
    if (group) dock?.moveGroup(group.id, { position: 'window', popout: true, bounds });
  };

  const addCamera = () => {
    if (!dock) return;
    const panel = dock.addPanel({ title: `Cámara ${cameras + 1}`, component: 'camara' }, { position: 'right' });
    const group = dock.findPanel(panel.id)?.group;
    if (group) dock.updateGroup(group.id, { header: 'camara' });
    setCameras(cameras + 1);
  };

  return (
    <Tema.Provider value={tema}>
      <div className="demo-app">
        <div className="demo-toolbar">
          <button type="button" data-testid="add-counter" onClick={addCounter}>
            Contador nuevo
          </button>
          <button type="button" data-testid="add-camera" onClick={addCamera}>
            Cámara nueva
          </button>
          <button
            type="button"
            data-testid="float"
            onClick={float}
            title="Sacar el grupo activo a una ventana flotante. También: arrastrar una pestaña con Mayús"
          >
            Flotar
          </button>
          <button
            type="button"
            data-testid="popout"
            onClick={popOut}
            title="Sacar el grupo activo a una ventana del navegador. También: soltar una pestaña fuera de esta"
          >
            Popout
          </button>
          <Maximizar dock={dock} />
          <button type="button" data-testid="theme" onClick={() => setTema(tema === 'claro' ? 'oscuro' : 'claro')}>
            Tema: {tema}
          </button>
          <label title="Bloquear los sashes">
            <input
              type="checkbox"
              data-testid="lock"
              checked={locked}
              onChange={(event) => setLocked(event.target.checked)}
            />
            Bloquear
          </label>
          <Estado dock={dock} />
          <output className="demo-note" data-testid="changes">
            · {changes} cambios
          </output>
          <a href="/">Sin framework</a>
        </div>
        <Dock
          ref={setDock}
          className="demo-dock"
          defaultLayout={LAYOUT}
          components={COMPONENTS}
          headers={HEADERS}
          plugins={PLUGINS}
          locked={locked}
          onLayoutChange={() => setChanges((count) => count + 1)}
        />
      </div>
    </Tema.Provider>
  );
}

const app = document.getElementById('app');
if (!app) {
  throw new Error('Falta el elemento #app en react.html');
}

createRoot(app).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
