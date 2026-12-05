/**
 * @typedef {Object} DockOptions
 * @property {string} [className] Clases CSS adicionales para el elemento raíz.
 */

/**
 * @typedef {Object} Dock
 * @property {HTMLElement} element Elemento raíz, hijo de `container`.
 * @property {() => void} dispose Desmonta el dock. Llamarlo más de una vez no tiene efecto.
 */

const ROOT_CLASS = 'dock-root';

/**
 * Monta un dock vacío dentro de `container`.
 *
 * Esqueleto: solo crea y desmonta el elemento raíz. El layout llega con
 * splitview y grid.
 *
 * @param {HTMLElement} container
 * @param {DockOptions} [options]
 * @returns {Dock}
 */
export function createDock(container, options = {}) {
  // `ownerDocument` y no el `document` global: el contenedor puede vivir en una
  // ventana popout, que tiene su propio documento.
  const element = container.ownerDocument.createElement('div');
  element.className = options.className ? `${ROOT_CLASS} ${options.className}` : ROOT_CLASS;
  container.appendChild(element);

  return {
    element,
    dispose() {
      element.remove();
    },
  };
}
