import { useContext } from 'react';
import { DockContext } from './context.js';

/** @typedef {import('./context.js').DockHandle} DockHandle */

/**
 * El dock en el que está el componente. Solo funciona dentro de un panel o de
 * una cabecera de `<Dock>`; fuera, el dock se obtiene con la `ref` de `<Dock>`.
 *
 * @returns {DockHandle}
 */
export function useDock() {
  const dock = useContext(DockContext);
  if (!dock) throw new Error('`useDock` solo funciona dentro de un panel o de una cabecera de <Dock>');
  return dock;
}
