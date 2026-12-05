import { createDock, Splitview } from '@chinampa/core';
import '@chinampa/core/styles.css';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Falta el elemento #app en index.html');
}

const dock = createDock(app);

/**
 * @param {string} name
 * @param {number} minimumSize
 */
function demoView(name, minimumSize) {
  const element = document.createElement('div');
  element.className = 'demo-pane';
  element.dataset.testid = `pane-${name}`;
  element.textContent = `${name} · mínimo ${minimumSize}px`;
  return { element, minimumSize };
}

// Demo del splitview: tres columnas, y la del centro partida en dos filas.
const columns = new Splitview(dock.element, { orientation: 'horizontal' });
columns.addView(demoView('lista', 120), { size: 240 });

const centerHost = document.createElement('div');
const rows = new Splitview(centerHost, { orientation: 'vertical' });
rows.addView(demoView('mapa', 100), { size: 400 });
rows.addView(demoView('detalle', 80), { size: 200 });
columns.addView(
  {
    element: centerHost,
    minimumSize: 200,
    // `rows` es vertical: su eje es el alto.
    layout: (width, height) => rows.layout(height, width),
  },
  { size: 560 },
);

columns.addView(demoView('camaras', 160), { size: 320 });

new ResizeObserver(() => {
  columns.layout(dock.element.clientWidth, dock.element.clientHeight);
}).observe(dock.element);
