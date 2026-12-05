/**
 * Utilidades para los tests del modelo. No forman parte del paquete.
 */

import { applyCommand } from './commands.js';
import { EMPTY_LAYOUT, isSize } from './layout.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./layout.js').BranchNode} BranchNode */
/** @typedef {import('./layout.js').LayoutNode} LayoutNode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */

/**
 * Estado que resulta de aplicar los comandos, en orden, a un layout vacío.
 *
 * @param {...LayoutCommand} commands
 * @returns {LayoutState}
 */
export function build(...commands) {
  return commands.reduce(applyCommand, EMPTY_LAYOUT);
}

/**
 * Dibuja el layout en una línea, para comparar árboles de un vistazo.
 *
 * - Grupo: `(a b*)`, con `*` en el panel a la vista.
 * - Grupo con el foco: `>(a*)`.
 * - Rama: `H[...]` si es horizontal y `V[...]` si es vertical.
 * - Layout vacío: `vacío`.
 *
 * @param {LayoutState} state
 */
export function sketch(state) {
  /**
   * @param {LayoutNode} node
   * @returns {string}
   */
  const draw = (node) => {
    if (node.type === 'branch') {
      return `${node.orientation === 'horizontal' ? 'H' : 'V'}[${node.children.map(draw).join(' ')}]`;
    }
    const panels = node.panels.map((panel) => (panel.id === node.activePanelId ? `${panel.id}*` : panel.id));
    return `${node.id === state.activeGroupId ? '>' : ''}(${panels.join(' ')})`;
  };

  return state.root ? draw(state.root) : 'vacío';
}

/**
 * La raíz del layout, que tiene que ser una rama.
 *
 * @param {LayoutState} state
 * @returns {BranchNode}
 */
export function rootBranch(state) {
  if (state.root?.type !== 'branch') throw new Error(`La raíz no es una rama: ${sketch(state)}`);
  return state.root;
}

/**
 * Comprueba que el estado cumple las reglas del modelo. Devuelve la lista de
 * las que incumple, vacía si todo está bien.
 *
 * @param {LayoutState} state
 * @returns {string[]}
 */
export function problems(state) {
  /** @type {string[]} */
  const found = [];
  const nodeIds = new Set();
  const groupIds = new Set();
  const panelIds = new Set();

  /**
   * @param {boolean} ok
   * @param {string} message
   */
  const check = (ok, message) => {
    if (!ok) found.push(message);
  };

  /**
   * @param {LayoutNode} node
   * @param {BranchNode} [parent]
   */
  const visit = (node, parent) => {
    check(Object.isFrozen(node), `${node.id}: no es inmutable`);
    check(!nodeIds.has(node.id), `${node.id}: id de nodo repetido`);
    nodeIds.add(node.id);

    if (node.type === 'group') {
      groupIds.add(node.id);
      check(Object.isFrozen(node.panels), `${node.id}: la lista de paneles no es inmutable`);
      check(node.panels.length > 0, `${node.id}: grupo sin paneles`);
      check(
        node.panels.some((panel) => panel.id === node.activePanelId),
        `${node.id}: el panel a la vista no está en el grupo`,
      );
      for (const panel of node.panels) {
        check(Object.isFrozen(panel), `${panel.id}: el panel no es inmutable`);
        check(!panelIds.has(panel.id), `${panel.id}: id de panel repetido`);
        panelIds.add(panel.id);
      }
      return;
    }

    check(Object.isFrozen(node.children) && Object.isFrozen(node.sizes), `${node.id}: sus listas no son inmutables`);
    check(node.children.length >= 2, `${node.id}: rama con menos de dos hijos`);
    check(node.sizes.length === node.children.length, `${node.id}: no hay un peso por hijo`);
    check(node.sizes.every(isSize), `${node.id}: pesos no válidos`);
    check(parent?.orientation !== node.orientation, `${node.id}: misma orientación que la rama que la contiene`);
    for (const child of node.children) visit(child, node);
  };

  check(Object.isFrozen(state), 'el estado no es inmutable');
  check(Number.isInteger(state.nextId) && state.nextId > 0, 'nextId no es un entero positivo');
  if (state.root) {
    visit(state.root);
    check(groupIds.has(state.activeGroupId), 'el grupo con el foco no existe');
  } else {
    check(state.activeGroupId === null, 'hay un grupo con el foco en un layout vacío');
  }
  return found;
}
