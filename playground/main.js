import { createDock, findGroup, getGroups } from '@chinampa/core';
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
      </script>
    </body>`;

  element.append(frame, grip);
  return { element };
};

/**
 * Cabecera propia: una barra con el nombre del panel a la vista y un botón
 * que lo cierra. Un grupo la elige con `header: 'camara'`.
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

  close.addEventListener('click', () => dock.model.dispatch({ type: 'removePanel', panelId: current.activePanelId }));
  return { element, update };
};

const dock = createDock(app, {
  layout: initialLayout(),
  components: { texto, camara },
  headers: { camara: cameraHeader },
});
const { model } = dock;

let created = 0;
const newPanel = () => ({ title: `Panel ${++created}`, component: 'texto' });

/** Grupo que tiene el foco. */
const activeGroup = () => {
  const { activeGroupId } = model.state;
  return activeGroupId === null ? undefined : findGroup(model.state, activeGroupId);
};

/** @param {LayoutPosition} position */
const addPanelAt = (position) => {
  model.dispatch({ type: 'addPanel', panel: newPanel(), target: { groupId: activeGroup()?.id, position } });
};

/** @param {LayoutPosition} position Borde del layout al que va el grupo activo. */
const moveActiveGroupTo = (position) => {
  const group = activeGroup();
  if (group) model.dispatch({ type: 'moveGroup', groupId: group.id, target: { position } });
};

/** @type {Record<string, () => void>} */
const actions = {
  'add-tab': () => addPanelAt('center'),
  'add-right': () => addPanelAt('right'),
  'add-bottom': () => addPanelAt('bottom'),
  'close-group': () => {
    const group = activeGroup();
    if (group) model.dispatch({ type: 'removeGroup', groupId: group.id });
  },
  'move-panel': () => {
    const group = activeGroup();
    const groups = getGroups(model.state);
    if (!group || groups.length < 2) return;

    const next = groups[(groups.indexOf(group) + 1) % groups.length];
    model.dispatch({ type: 'movePanel', panelId: group.activePanelId, target: { groupId: next.id } });
  },
  'move-right': () => moveActiveGroupTo('right'),
  'move-bottom': () => moveActiveGroupTo('bottom'),
  mosaic: () => model.fromJSON(mosaicLayout()),
  reset: () => model.fromJSON(initialLayout()),
  save: () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(model));
    refreshToolbar();
  },
  restore: () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) model.fromJSON(JSON.parse(saved));
  },
};

for (const button of document.querySelectorAll('[data-action]')) {
  if (!(button instanceof HTMLButtonElement)) continue;
  button.addEventListener('click', () => actions[button.dataset.action ?? '']?.());
}

const header = document.querySelector('[data-testid="header"]');
if (header instanceof HTMLSelectElement) {
  header.addEventListener('change', () => {
    const group = activeGroup();
    // Sin valor, el grupo vuelve a la cabecera por defecto del dock.
    if (group) model.dispatch({ type: 'updateGroup', groupId: group.id, changes: { header: header.value || undefined } });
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

function refreshToolbar() {
  const group = activeGroup();
  for (const control of document.querySelectorAll('[data-needs-group]')) {
    if (control instanceof HTMLButtonElement) control.disabled = !group;
  }
  if (header instanceof HTMLSelectElement) {
    header.disabled = !group;
    header.value = group?.header ?? '';
  }
  const restore = document.querySelector('[data-action="restore"]');
  if (restore instanceof HTMLButtonElement) restore.disabled = localStorage.getItem(STORAGE_KEY) === null;

  const status = document.querySelector('[data-testid="status"]');
  if (status) {
    const count = getGroups(model.state).length;
    status.textContent = `${count} ${count === 1 ? 'grupo' : 'grupos'} · activo: ${group?.id ?? 'ninguno'}`;
  }
}
model.onDidChange(refreshToolbar);
refreshToolbar();

// Para explorar desde la consola y para los tests e2e.
Object.assign(window, { chinampa: { dock, model } });
