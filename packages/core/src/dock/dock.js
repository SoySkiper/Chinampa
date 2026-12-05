import { MessageBus } from '../bus/message-bus.js';
import { DisposableStore, toDisposable } from '../lifecycle/disposable.js';

/**
 * @typedef {Object} DockOptions
 * @property {string} [className] Clases CSS adicionales para el elemento raíz.
 */

/**
 * @typedef {Object} Dock
 * @property {HTMLElement} element Elemento raíz, hijo de `container`.
 * @property {MessageBus} bus Canal de comunicación entre los paneles de este
 *   dock. Se destruye con él.
 * @property {() => void} dispose Desmonta el dock. Llamarlo más de una vez no tiene efecto.
 */

const ROOT_CLASS = 'dock-root';

/**
 * Monta un dock vacío dentro de `container`.
 *
 * Esqueleto: solo crea y desmonta el elemento raíz y el bus. El layout llega
 * con splitview y grid (pasos 3 a 5 de docs/ARCHITECTURE.md).
 *
 * @param {HTMLElement} container
 * @param {DockOptions} [options]
 * @returns {Dock}
 */
export function createDock(container, options = {}) {
  const disposables = new DisposableStore();

  // `ownerDocument` y no el `document` global: el contenedor puede vivir en una
  // ventana popout, que tiene su propio documento.
  const element = container.ownerDocument.createElement('div');
  element.className = options.className ? `${ROOT_CLASS} ${options.className}` : ROOT_CLASS;
  container.appendChild(element);
  disposables.add(toDisposable(() => element.remove()));

  const bus = disposables.add(new MessageBus());

  return {
    element,
    bus,
    dispose: () => disposables.dispose(),
  };
}
