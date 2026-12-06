import { createContext } from 'react';

/**
 * El dock del core, tal como lo devuelve `createDock`. Es lo que entregan la
 * `ref` de `<Dock>` y `useDock`. Lleva otro nombre para no chocar con el
 * componente.
 *
 * @typedef {import('@chinampa/core').Dock} DockHandle
 */

/**
 * Dock del `<Dock>` más cercano. Solo tiene valor dentro de sus paneles y de
 * sus cabeceras.
 *
 * @type {import('react').Context<DockHandle | null>}
 */
export const DockContext = createContext(/** @type {DockHandle | null} */ (null));
