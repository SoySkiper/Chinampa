import { createDock, getGroups, Grid, LayoutModel } from '@chinampa/core';
import '@chinampa/core/styles.css';

/** @typedef {import('@chinampa/core').GridGroupView} GridGroupView */
/** @typedef {import('@chinampa/core').GroupNode} GroupNode */
/** @typedef {import('@chinampa/core').LayoutInput} LayoutInput */
/** @typedef {import('@chinampa/core').LayoutPosition} LayoutPosition */
/** @typedef {import('@chinampa/core').PanelState} PanelState */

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
      { type: 'group', id: 'lista', panels: [{ id: 'p-lista', title: 'Lista' }] },
      {
        type: 'branch',
        id: 'centro',
        orientation: 'vertical',
        sizes: [400, 200],
        children: [
          { type: 'group', id: 'mapa', panels: [{ id: 'p-mapa', title: 'Mapa' }] },
          {
            type: 'group',
            id: 'detalle',
            panels: [
              { id: 'p-detalle', title: 'Detalle' },
              { id: 'p-eventos', title: 'Eventos' },
            ],
          },
        ],
      },
      { type: 'group', id: 'camaras', panels: [{ id: 'p-camara', title: 'Cámara', component: 'iframe' }] },
    ],
  },
});

/**
 * Mosaico de cuatro cámaras, sin tamaños: se reparten a partes iguales.
 *
 * @returns {LayoutInput}
 */
const mosaicLayout = () => {
  /** @param {number} number */
  const camera = (number) => ({
    type: /** @type {const} */ ('group'),
    id: `cam-${number}`,
    panels: [{ id: `p-cam-${number}`, title: `Cámara ${number}`, component: 'iframe' }],
  });
  /** @param {number[]} numbers */
  const row = (numbers) => ({
    type: /** @type {const} */ ('branch'),
    orientation: /** @type {const} */ ('horizontal'),
    children: numbers.map(camera),
  });
  return { version: 1, root: { type: 'branch', orientation: 'vertical', children: [row([1, 2]), row([3, 4])] } };
};

const model = new LayoutModel({ layout: initialLayout() });

/**
 * Contenido de un panel. El de tipo `iframe` enseña cuándo se cargó, para ver
 * a simple vista que mover su grupo no lo recarga.
 *
 * @param {PanelState} panel
 */
function createContent(panel) {
  if (panel.component === 'iframe') {
    const iframe = document.createElement('iframe');
    iframe.className = 'demo-content';
    iframe.title = panel.title ?? panel.id;
    iframe.srcdoc = `<!doctype html>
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
    return iframe;
  }

  const element = document.createElement('div');
  element.className = 'demo-content';
  element.textContent = panel.title ?? panel.id;
  return element;
}

/**
 * Vista de demostración de un grupo: una tira con sus pestañas y el panel a
 * la vista. La vista de verdad llega con el paso 6.
 *
 * @param {GroupNode} group
 * @returns {GridGroupView}
 */
function createGroupView(group) {
  const element = document.createElement('div');
  element.className = 'demo-group';
  element.dataset.testid = `group-${group.id}`;

  const tabs = element.appendChild(document.createElement('div'));
  tabs.className = 'demo-tabs';
  const size = document.createElement('span');
  size.className = 'demo-size';
  const body = element.appendChild(document.createElement('div'));
  body.className = 'demo-body';

  /** Id de panel → su contenido. @type {Map<string, HTMLElement>} */
  const contents = new Map();

  /** @param {GroupNode} current */
  const update = (current) => {
    tabs.replaceChildren(
      ...current.panels.map((panel) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'demo-tab';
        tab.textContent = panel.title ?? panel.id;
        tab.setAttribute('aria-selected', String(panel.id === current.activePanelId));
        tab.addEventListener('click', () => model.dispatch({ type: 'setActivePanel', panelId: panel.id }));
        return tab;
      }),
      size,
    );

    // Cada contenido se crea una vez y solo se oculta: así un iframe no se
    // recarga al cambiar de pestaña.
    for (const panel of current.panels) {
      let content = contents.get(panel.id);
      if (!content) {
        content = body.appendChild(createContent(panel));
        contents.set(panel.id, content);
      }
      content.hidden = panel.id !== current.activePanelId;
    }
    for (const [id, content] of contents) {
      if (current.panels.some((panel) => panel.id === id)) continue;
      contents.delete(id);
      content.remove();
    }
  };
  update(group);

  return {
    element,
    minimumWidth: 120,
    minimumHeight: 80,
    update,
    layout: (width, height) => {
      size.textContent = `${width} × ${height}`;
    },
  };
}

const dock = createDock(app);
const grid = new Grid(dock.element, { model, createGroupView });

new ResizeObserver(() => {
  grid.layout(dock.element.clientWidth, dock.element.clientHeight);
}).observe(dock.element);

let created = 0;
const newPanel = () => ({ title: `Panel ${++created}` });

/** @param {LayoutPosition} position */
const addPanelAt = (position) => {
  const groupId = model.state.activeGroupId ?? undefined;
  model.dispatch({ type: 'addPanel', panel: newPanel(), target: { groupId, position } });
};

/** @param {LayoutPosition} position Borde del layout al que va el grupo activo. */
const moveActiveGroupTo = (position) => {
  const groupId = model.state.activeGroupId;
  if (groupId) model.dispatch({ type: 'moveGroup', groupId, target: { position } });
};

/** @type {Record<string, () => void>} */
const actions = {
  'add-tab': () => addPanelAt('center'),
  'add-right': () => addPanelAt('right'),
  'add-bottom': () => addPanelAt('bottom'),
  'close-group': () => {
    const groupId = model.state.activeGroupId;
    if (groupId) model.dispatch({ type: 'removeGroup', groupId });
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

const lock = document.querySelector('[data-testid="lock"]');
if (lock instanceof HTMLInputElement) {
  lock.addEventListener('change', () => {
    grid.locked = lock.checked;
  });
}

function refreshToolbar() {
  const { activeGroupId } = model.state;
  for (const button of document.querySelectorAll('[data-needs-group]')) {
    if (button instanceof HTMLButtonElement) button.disabled = !activeGroupId;
  }
  const restore = document.querySelector('[data-action="restore"]');
  if (restore instanceof HTMLButtonElement) restore.disabled = localStorage.getItem(STORAGE_KEY) === null;

  const status = document.querySelector('[data-testid="status"]');
  if (status) {
    const count = getGroups(model.state).length;
    status.textContent = `${count} ${count === 1 ? 'grupo' : 'grupos'} · activo: ${activeGroupId ?? 'ninguno'}`;
  }
}
model.onDidChange(refreshToolbar);
refreshToolbar();

// Para explorar desde la consola y para los tests e2e.
Object.assign(window, { chinampa: { model, grid } });
