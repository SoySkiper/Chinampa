import { Component, act, createElement as h, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Dock } from './dock.js';

/** @typedef {import('@chinampa/core').LayoutInput} LayoutInput */
/** @typedef {import('./context.js').DockHandle} DockHandle */
/** @typedef {import('./dock.js').DockProps} DockProps */
/** @typedef {import('./dock.js').PanelProps} PanelProps */

// Le dice a React que el entorno de test usa `act`.
/** @type {any} */ (globalThis).IS_REACT_ACT_ENVIRONMENT = true;

/** Raíces montadas en el test en curso. @type {Set<import('react-dom/client').Root>} */
const roots = new Set();

/** Desmonta lo que el test haya dejado montado y vacía el documento. */
export function cleanup() {
  for (const root of roots) act(() => root.unmount());
  roots.clear();
  document.body.replaceChildren();
}

/**
 * @param {import('react').ReactNode} node
 * @param {HTMLElement} [container] Dónde montarlo. Por defecto, en un
 *   elemento nuevo del documento.
 */
export function render(node, container = document.body.appendChild(document.createElement('div'))) {
  const root = createRoot(container);
  roots.add(root);
  act(() => root.render(node));

  return {
    container,
    /** @param {import('react').ReactNode} next */
    rerender: (next) => act(() => root.render(next)),
    unmount: () => {
      roots.delete(root);
      act(() => root.unmount());
    },
  };
}

/**
 * `H[(mapa* lista) (camara*)]`. En 800 × 600, el grupo `izq` mide 300 de ancho.
 *
 * @param {string} [header] Cabecera del grupo `der`.
 * @returns {LayoutInput}
 */
export const twoGroups = (header) => ({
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
      {
        type: 'group',
        id: 'der',
        ...(header ? { header } : {}),
        panels: [{ id: 'camara', component: 'texto', title: 'Cámara 1' }],
      },
    ],
    sizes: [300, 500],
  },
});

/** Panel que enseña su título y si está a la vista. */
export function Texto(/** @type {PanelProps} */ { panel, visible }) {
  return h('p', { className: 'texto', 'data-visible': String(visible) }, panel.title);
}

/**
 * Monta un `<Dock>` con el layout de dos grupos y el componente `texto`, y le
 * da tamaño: jsdom no tiene `ResizeObserver`.
 *
 * @param {Partial<DockProps>} [props]
 */
export function mountDock(props = {}) {
  /** @type {import('react').RefObject<DockHandle | null>} */
  const ref = createRef();
  /** @param {Partial<DockProps>} [changes] */
  const element = (changes) =>
    h(Dock, { ref, defaultLayout: twoGroups(), components: { texto: Texto }, ...props, ...changes });

  const view = render(element());
  const dock = /** @type {DockHandle} */ (ref.current);
  act(() => dock.layout(800, 600));

  return {
    ...view,
    dock,
    ref,
    /**
     * Vuelve a pintar el `<Dock>` con otras props.
     *
     * @param {Partial<DockProps>} changes
     */
    update: (changes) => view.rerender(element(changes)),
  };
}

/**
 * Envoltorio del contenido de un panel dentro del dock.
 *
 * @param {string} panelId
 * @returns {HTMLElement | null}
 */
export const panelElement = (panelId) => document.querySelector(`.dock-panel[data-panel-id="${panelId}"]`);

/**
 * @param {string} panelId
 * @returns {HTMLElement}
 */
export const tab = (panelId) => {
  const element = document.querySelector(`.dock-tab[data-panel-id="${panelId}"]`);
  if (!element) throw new Error(`No hay pestaña de "${panelId}"`);
  return /** @type {HTMLElement} */ (element);
};

/**
 * @param {EventTarget} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
export function pointer(target, type, init = {}) {
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
  });
}

/**
 * Arrastra con el puntero desde `handle` hasta un punto del dock y suelta.
 * jsdom no calcula posiciones: el dock queda en la esquina de la ventana, así
 * que las coordenadas de la ventana son las del dock.
 *
 * @param {HTMLElement} handle
 * @param {[number, number]} to
 */
export function dragTo(handle, [clientX, clientY]) {
  pointer(handle, 'pointerdown', { clientX: 0, clientY: 0 });
  pointer(document.body, 'pointermove', { clientX, clientY, buttons: 1 });
  pointer(document.body, 'pointerup', { clientX, clientY });
}

/**
 * @typedef {Object} CatchProps
 * @property {(error: unknown) => void} onError
 * @property {import('react').ReactNode} [children]
 */

/**
 * Recoge el error de lo que tiene dentro, para comprobarlo en un test.
 *
 * @extends {Component<CatchProps, { failed: boolean }>}
 */
export class Catch extends Component {
  /** @type {{ failed: boolean }} */
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  /** @param {unknown} error */
  componentDidCatch(error) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
