import { createDock } from '@chinampa/core';
import { floating } from '@chinampa/core/floating';
import { KEY_TOPIC, keyboard } from '@chinampa/core/keyboard';
import { maximize } from '@chinampa/core/maximize';
import { popout } from '@chinampa/core/popout';
import '@chinampa/core/styles.css';

/** @typedef {import('@chinampa/core').GroupNode} GroupNode */
/** @typedef {import('@chinampa/core').HeaderFactory} HeaderFactory */
/** @typedef {import('@chinampa/core').LayoutInput} LayoutInput */
/** @typedef {import('@chinampa/core').LayoutPosition} LayoutPosition */
/** @typedef {import('@chinampa/core').PanelFactory} PanelFactory */

const STORAGE_KEY = 'chinampa:playground:layout';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Falta el elemento #app en index.html');
}

/**
 * Tres columnas, con la del centro partida en dos filas. Está escrito a mano:
 * los pesos son los píxeles que tendría cada hueco en una ventana de 1120.
 *
 * @returns {LayoutInput}
 */
const initialLayout = () => ({
  version: 1,
  root: {
    type: 'branch',
    id: 'columnas',
    orientation: 'horizontal',
    sizes: [240, 560, 320],
    children: [
      { type: 'group', id: 'lista', panels: [{ id: 'p-lista', title: 'Lista', component: 'texto' }] },
      {
        type: 'branch',
        id: 'centro',
        orientation: 'vertical',
        sizes: [400, 200],
        children: [
          { type: 'group', id: 'mapa', panels: [{ id: 'p-mapa', title: 'Mapa', component: 'texto' }] },
          {
            type: 'group',
            id: 'detalle',
            panels: [
              { id: 'p-detalle', title: 'Detalle', component: 'texto' },
              { id: 'p-eventos', title: 'Eventos', component: 'texto' },
            ],
          },
        ],
      },
      {
        type: 'group',
        id: 'camaras',
        // Este grupo cambia las pestañas por la cabecera propia de más abajo.
        header: 'camara',
        panels: [{ id: 'p-camara', title: 'Cámara', component: 'camara' }],
      },
    ],
  },
});

/**
 * Mosaico de cuatro cámaras sin cabecera ni tamaños: se reparten a partes
 * iguales.
 *
 * @returns {LayoutInput}
 */
const mosaicLayout = () => {
  /** @param {number} number */
  const camera = (number) => ({
    type: /** @type {const} */ ('group'),
    id: `cam-${number}`,
    header: 'none',
    panels: [{ id: `p-cam-${number}`, title: `Cámara ${number}`, component: 'camara' }],
  });
  /** @param {number[]} numbers */
  const row = (numbers) => ({
    type: /** @type {const} */ ('branch'),
    orientation: /** @type {const} */ ('horizontal'),
    children: numbers.map(camera),
  });
  return { version: 1, root: { type: 'branch', orientation: 'vertical', children: [row([1, 2]), row([3, 4])] } };
};

/**
 * Panel de texto: su título y el tamaño que le da el dock.
 *
 * @type {PanelFactory}
 */
const texto = ({ panel }) => {
  const element = document.createElement('div');
  element.className = 'demo-content';
  const title = element.appendChild(document.createElement('strong'));
  title.textContent = panel.title ?? panel.id;
  const size = element.appendChild(document.createElement('span'));
  size.className = 'demo-size';

  return {
    element,
    update: (current) => {
      title.textContent = current.title ?? current.id;
    },
    layout: (width, height) => {
      size.textContent = `${width} × ${height}`;
    },
  };
};

/**
 * Panel de cámara: un iframe que enseña cuándo se cargó, para ver a simple
 * vista que moverlo, o cambiar de pestaña, no lo recarga.
 *
 * Encima lleva un asa propia: el contenido de un panel también puede
 * arrastrarlo. En el mosaico, que no tiene cabeceras, es la forma de mover
 * una cámara.
 *
 * Las teclas de dentro de un iframe no salen de él. El de la cámara reenvía a
 * su página las que pueden ser un atajo, y el panel las pasa al plugin de
 * teclado por el bus: así `F6` saca el foco de la cámara y `Mayús+flecha` la
 * mueve.
 *
 * @type {PanelFactory}
 */
const camara = ({ panel, dock }) => {
  const element = document.createElement('div');
  element.className = 'demo-camera';

  const grip = document.createElement('div');
  grip.className = 'demo-grip';
  grip.title = 'Arrastrar';
  grip.textContent = '⠿';
  grip.addEventListener('pointerdown', (event) => dock.startDrag(event, { panelId: panel.id }));

  const frame = document.createElement('iframe');
  frame.title = panel.title ?? panel.id;
  frame.srcdoc = `<!doctype html>
    <body style="display:grid;place-items:center;height:100vh;margin:0;font:13px system-ui;text-align:center;color:#e6edf3;background:#0d1117">
      <div>Cargado a las <b id="loaded"></b><br />Lleva <b id="alive">0</b> s sin recargarse</div>
      <script>
        const start = Date.now();
        document.getElementById('loaded').textContent = new Date().toLocaleTimeString();
        setInterval(() => {
          document.getElementById('alive').textContent = Math.round((Date.now() - start) / 1000);
        }, 1000);
        addEventListener('keydown', ({ key, ctrlKey, altKey, shiftKey, metaKey }) => {
          if (key === 'F6' || key === 'Tab' || key === 'Escape' || ctrlKey || altKey || shiftKey) {
            parent.postMessage({ type: 'key', key, ctrlKey, altKey, shiftKey, metaKey }, '*');
          }
        });
      </script>
    </body>`;

  /** @param {MessageEvent} event */
  const onMessage = (event) => {
    if (event.source === frame.contentWindow && event.data?.type === 'key') {
      dock.bus.emit(KEY_TOPIC, { ...event.data, panelId: panel.id });
    }
  };
  // El mensaje llega a la ventana en la que está el iframe, que cambia si el
  // panel sale a una popout.
  /** @type {Window} */
  let view = window;
  view.addEventListener('message', onMessage);

  element.append(frame, grip);
  return {
    element,
    setDocument: (next) => {
      view.removeEventListener('message', onMessage);
      view = next.defaultView ?? window;
      view.addEventListener('message', onMessage);
    },
    dispose: () => view.removeEventListener('message', onMessage),
  };
};

/**
 * Cabecera propia: una barra con el nombre del panel a la vista y un botón
 * que lo cierra. Un grupo la elige con `header: 'camara'`.
 *
 * Como no deja elegir entre varios paneles, pide `swap`: lo que se suelta
 * sobre ella o en el centro de su grupo se intercambia con lo que hay, en
 * lugar de apilarse detrás.
 *
 * @type {HeaderFactory}
 */
const cameraHeader = ({ group, dock }) => {
  const element = document.createElement('div');
  element.className = 'demo-camera-header';
  const title = element.appendChild(document.createElement('span'));
  title.className = 'demo-camera-title';
  const close = element.appendChild(document.createElement('button'));
  close.type = 'button';
  close.title = dock.labels.close;
  close.textContent = '×';

  let current = group;
  /** @param {GroupNode} next */
  const update = (next) => {
    current = next;
    const active = next.panels.find((panel) => panel.id === next.activePanelId);
    const rest = next.panels.length - 1;
    title.textContent = `${active?.title ?? next.activePanelId}${rest > 0 ? ` (+${rest})` : ''}`;
  };
  update(group);

  close.addEventListener('click', () => dock.removePanel(current.activePanelId));
  return { element, swap: true, update };
};

/** Con el mosaico fijo, lo que se arrastra solo puede cambiarse de sitio con otra cosa. */
let swapOnly = false;

const dock = createDock(app, {
  layout: initialLayout(),
  components: { texto, camara },
  headers: { camara: cameraHeader },
  // Ventanas flotantes: se mueven por su cabecera, cambian de tamaño por sus
  // bordes y se abren al soltar con Mayús lo que se arrastra. Y maximizar: un
  // doble clic en la cabecera de un grupo le da todo el dock. Y el teclado:
  // con el foco en una pestaña, lo que hace el puntero se hace con atajos
  // (F6 cambia de grupo, Mayús+flecha mueve el panel, Mayús+Intro maximiza).
  // Y las ventanas popout: lo que se suelta fuera de la ventana del navegador
  // sale a una propia, que se puede llevar a otra pantalla.
  plugins: [floating(), maximize({ button: true }), keyboard(), popout()],
  canDrop: ({ command }) => !swapOnly || command.type === 'swapPanels' || command.type === 'swapGroups',
});
// Para probar el API desde la consola del navegador.
Object.assign(window, { dock });

let created = 0;
const newPanel = () => ({ title: `Panel ${++created}`, component: 'texto' });

/** @param {LayoutPosition} position */
const addPanelAt = (position) => {
  dock.addPanel(newPanel(), { groupId: dock.activeGroup?.id, position });
};

/** @param {LayoutPosition} position Borde del layout al que va el grupo activo. */
const moveActiveGroupTo = (position) => {
  const group = dock.activeGroup;
  if (group) dock.moveGroup(group.id, { position });
};

/** Ancho que toma un grupo con «Ancho fijo». */
const FIXED_WIDTH = 240;

/** @type {Record<string, () => void>} */
const actions = {
  'add-tab': () => addPanelAt('center'),
  'add-right': () => addPanelAt('right'),
  'add-bottom': () => addPanelAt('bottom'),
  'close-group': () => {
    const group = dock.activeGroup;
    if (group) dock.removeGroup(group.id);
  },
  'move-panel': () => {
    const { activeGroup: group, groups } = dock;
    if (!group || groups.length < 2) return;

    const next = groups[(groups.indexOf(group) + 1) % groups.length];
    dock.movePanel(group.activePanelId, { groupId: next.id });
  },
  'move-right': () => moveActiveGroupTo('right'),
  'move-bottom': () => moveActiveGroupTo('bottom'),
  float: () => {
    const group = dock.activeGroup;
    if (group) dock.moveGroup(group.id, { position: 'window' });
  },
  popout: () => {
    const group = dock.activeGroup;
    // Las medidas de una popout son de pantalla: sale un poco más abajo que
    // esta ventana.
    const bounds = { x: window.screenX + 80, y: window.screenY + 120, width: 640, height: 420 };
    if (group) dock.moveGroup(group.id, { position: 'window', popout: true, bounds });
  },
  maximize: () => {
    const group = dock.activeGroup;
    if (dock.maximizedGroup) dock.restoreGroup();
    else if (group) dock.maximizeGroup(group.id);
  },
  mosaic: () => dock.fromJSON(mosaicLayout()),
  reset: () => dock.fromJSON(initialLayout()),
  save: () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dock));
    refreshToolbar();
  },
  restore: () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) dock.fromJSON(JSON.parse(saved));
  },
};

for (const button of document.querySelectorAll('[data-action]')) {
  if (!(button instanceof HTMLButtonElement)) continue;
  button.addEventListener('click', () => actions[button.dataset.action ?? '']?.());
}

const header = document.querySelector('[data-testid="header"]');
if (header instanceof HTMLSelectElement) {
  header.addEventListener('change', () => {
    const group = dock.activeGroup;
    // Sin valor, el grupo vuelve a la cabecera por defecto del dock.
    if (group) dock.updateGroup(group.id, { header: header.value || undefined });
  });
}

// Con el mínimo igual al máximo, el grupo activo no cambia de ancho: ni al
// arrastrar sus sashes ni al cambiar el tamaño de la ventana.
const fixed = document.querySelector('[data-testid="fixed"]');
if (fixed instanceof HTMLInputElement) {
  fixed.addEventListener('change', () => {
    const group = dock.activeGroup;
    const width = fixed.checked ? FIXED_WIDTH : undefined;
    if (group) dock.updateGroup(group.id, { minimumWidth: width, maximumWidth: width });
  });
}

// Un panel nuevo se arrastra desde fuera del dock y se añade al soltarlo.
let cameras = 0;
for (const chip of document.querySelectorAll('[data-new]')) {
  if (!(chip instanceof HTMLElement)) continue;
  chip.addEventListener('pointerdown', (event) => {
    const panel = chip.dataset.new === 'camara' ? { title: `Cámara nueva ${++cameras}`, component: 'camara' } : newPanel();
    dock.startDrag(event, { panel });
  });
}

const dnd = document.querySelector('[data-testid="dnd"]');
if (dnd instanceof HTMLInputElement) {
  dnd.addEventListener('change', () => {
    dock.dragAndDrop = dnd.checked;
  });
}

const onlySwap = document.querySelector('[data-testid="swap-only"]');
if (onlySwap instanceof HTMLInputElement) {
  onlySwap.addEventListener('change', () => {
    swapOnly = onlySwap.checked;
  });
}

const lock = document.querySelector('[data-testid="lock"]');
if (lock instanceof HTMLInputElement) {
  lock.addEventListener('change', () => {
    dock.locked = lock.checked;
  });
}

const spaced = document.querySelector('[data-testid="spaced"]');
if (spaced instanceof HTMLInputElement) {
  // Solo cambia variables CSS: el dock se entera por su cuenta y recoloca el
  // contenido de los paneles.
  spaced.addEventListener('change', () => app.classList.toggle('demo-spaced', spaced.checked));
}

// Los eventos del dock: cuántos paneles han entrado y salido, y cuál es el
// activo.
let added = 0;
let removed = 0;
function refreshEvents() {
  const events = document.querySelector('[data-testid="events"]');
  if (!events) return;
  const active = dock.activePanel;
  events.textContent = `entran ${added} · salen ${removed} · panel activo: ${active?.title ?? active?.id ?? 'ninguno'}`;
}
dock.onDidAddPanel(() => {
  added++;
  refreshEvents();
});
dock.onDidRemovePanel(() => {
  removed++;
  refreshEvents();
});
dock.onDidActivePanelChange(refreshEvents);
refreshEvents();

function refreshToolbar() {
  const group = dock.activeGroup;
  for (const control of document.querySelectorAll('[data-needs-group]')) {
    if (control instanceof HTMLButtonElement) control.disabled = !group;
  }
  if (header instanceof HTMLSelectElement) {
    header.disabled = !group;
    header.value = group?.header ?? '';
  }
  if (fixed instanceof HTMLInputElement) {
    fixed.disabled = !group;
    fixed.checked = group?.maximumWidth !== undefined;
  }
  const maximized = dock.maximizedGroup;
  document.querySelector('[data-action="maximize"]')?.setAttribute('aria-pressed', String(maximized !== undefined));

  const restore = document.querySelector('[data-action="restore"]');
  if (restore instanceof HTMLButtonElement) restore.disabled = localStorage.getItem(STORAGE_KEY) === null;

  const status = document.querySelector('[data-testid="status"]');
  if (status) {
    const count = dock.groups.length;
    const floats = dock.windows.length;
    const out = dock.windows.filter((item) => item.popout).length;
    const outside = out === 0 ? '' : ` (${out} fuera)`;
    const windows = floats === 0 ? '' : ` · ${floats} ${floats === 1 ? 'ventana' : 'ventanas'}${outside}`;
    const active = `activo: ${group?.id ?? 'ninguno'}${maximized ? ' (maximizado)' : ''}`;
    status.textContent = `${count} ${count === 1 ? 'grupo' : 'grupos'}${windows} · ${active}`;
  }
}
dock.onDidLayoutChange(refreshToolbar);
refreshToolbar();

// Para explorar desde la consola y para los tests e2e.
Object.assign(window, { chinampa: { dock, model: dock.model } });
