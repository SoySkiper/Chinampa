/**
 * Utilidades para los tests del modelo. No forman parte del paquete.
 */

import { applyCommand } from './commands.js';
import { EMPTY_LAYOUT, getGroups, getPanels, indexLayout, isSize } from './layout.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./commands.js').LayoutPosition} LayoutPosition */
/** @typedef {import('./commands.js').LayoutTarget} LayoutTarget */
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
 * - Grupo con el foco: `>(a*)`. Si además está maximizado: `>>(a*)`.
 * - Rama: `H[...]` si es horizontal y `V[...]` si es vertical.
 * - Layout principal vacío: `vacío`.
 * - Ventana: `w3{...}`, detrás del layout principal y en su orden. Si es
 *   popout: `w3^{...}`.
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
    const mark = node.id === state.maximizedGroupId ? '>>' : node.id === state.activeGroupId ? '>' : '';
    return `${mark}(${panels.join(' ')})`;
  };

  const main = state.root ? draw(state.root) : 'vacío';
  return [main, ...state.windows.map((item) => `${item.id}${item.popout ? '^' : ''}{${draw(item.root)}}`)].join(' ');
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
 * Generador pseudoaleatorio con semilla fija, para que los casos sean siempre
 * los mismos.
 *
 * @param {number} seed
 */
export function createRandom(seed) {
  let state = seed;
  /** @param {number} max Entero máximo, incluido. */
  return (max) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return Math.floor((state / 4294967296) * (max + 1));
  };
}

/** @type {LayoutPosition[]} */
const POSITIONS = ['center', 'left', 'right', 'top', 'bottom'];

const LIMIT_KEYS = /** @type {const} */ (['minimumWidth', 'maximumWidth', 'minimumHeight', 'maximumHeight']);

/**
 * Un comando válido al azar para `state`, junto con los ids de los paneles
 * que tiene que haber después de aplicarlo.
 *
 * @param {LayoutState} state
 * @param {(max: number) => number} random
 * @param {number} run Número de paso. Da id a los paneles nuevos.
 * @returns {{ command: LayoutCommand, panelIds: string[] }}
 */
export function randomCommand(state, random, run) {
  /**
   * @template T
   * @param {readonly T[]} items
   */
  const pick = (items) => items[random(items.length - 1)];

  const groups = getGroups(state);
  const panels = getPanels(state);
  const panelIds = panels.map((panel) => panel.id);
  const { windows } = state;
  const trees = [...(state.root ? [state.root] : []), ...windows.map((item) => item.root)];
  const branches = trees
    .flatMap((tree) => [...indexLayout(tree).nodes.values()])
    .filter((node) => node.type === 'branch');

  /** @returns {LayoutTarget} */
  const target = () => {
    /** @type {LayoutPosition} */
    const position = random(9) === 0 ? 'window' : pick(POSITIONS);
    const groupId = groups.length === 0 || random(3) === 0 ? undefined : pick(groups).id;
    // Una ventana entera solo es destino con un borde y sin grupo.
    const edge = position !== 'center' && position !== 'window';
    const windowId = groupId === undefined && edge && windows.length > 0 && random(1) === 0 ? pick(windows).id : undefined;
    const bounds =
      position === 'window' && random(1) === 0
        ? { x: random(600), y: random(400), width: 100 + random(400), height: 100 + random(300) }
        : undefined;
    const popout = position === 'window' && random(2) === 0 ? true : undefined;
    return { groupId, windowId, position, index: random(3) === 0 ? random(4) : undefined, bounds, popout };
  };

  // Con pocos paneles se añade más; con muchos, se quita más.
  const kind = panels.length === 0 ? 0 : panels.length > 14 ? 2 + random(1) : random(15);

  if (kind <= 1) {
    const id = `n${run}`;
    return {
      command: { type: 'addPanel', panel: { id }, target: target(), activate: random(4) !== 0 },
      panelIds: [...panelIds, id],
    };
  }
  if (kind === 2) {
    const { id } = pick(panels);
    return {
      command: { type: 'removePanel', panelId: id },
      panelIds: panelIds.filter((panelId) => panelId !== id),
    };
  }
  if (kind === 3) {
    const group = pick(groups);
    return {
      command: { type: 'removeGroup', groupId: group.id },
      panelIds: panelIds.filter((panelId) => !group.panels.some((panel) => panel.id === panelId)),
    };
  }
  if (kind <= 5) {
    return { command: { type: 'movePanel', panelId: pick(panels).id, target: target() }, panelIds };
  }
  if (kind === 6) {
    return { command: { type: 'moveGroup', groupId: pick(groups).id, target: target() }, panelIds };
  }
  if (kind === 7 && branches.length > 0) {
    const branch = pick(branches);
    return {
      command: { type: 'setSizes', branchId: branch.id, sizes: branch.children.map(() => random(500)) },
      panelIds,
    };
  }
  if (kind === 8) {
    return {
      command: { type: 'updatePanel', panelId: pick(panels).id, changes: { title: `Título ${run}` } },
      panelIds,
    };
  }
  if (kind === 9) {
    const changes =
      random(1) === 0
        ? { header: pick([undefined, 'none', 'tabs']) }
        : { minimumWidth: pick([undefined, 50, 120]), maximumWidth: pick([undefined, 120, 300]) };
    return { command: { type: 'updateGroup', groupId: pick(groups).id, changes }, panelIds };
  }
  if (kind === 10) {
    return { command: { type: 'swapPanels', panelId: pick(panels).id, withPanelId: pick(panels).id }, panelIds };
  }
  if (kind === 11) {
    return { command: { type: 'swapGroups', groupId: pick(groups).id, withGroupId: pick(groups).id }, panelIds };
  }
  if (kind === 12 && windows.length > 0) {
    const changes = pick([{ x: random(600), y: random(400) }, { width: 100 + random(400) }, { popout: random(1) === 0 }]);
    return { command: { type: 'updateWindow', windowId: pick(windows).id, changes }, panelIds };
  }
  if (kind === 13) {
    return { command: { type: 'maximizeGroup', groupId: pick(groups).id }, panelIds };
  }
  if (kind === 14) {
    return { command: { type: 'restoreGroup' }, panelIds };
  }
  return { command: { type: 'setActivePanel', panelId: pick(panels).id }, panelIds };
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
      check(
        !('header' in node) || (typeof node.header === 'string' && node.header !== ''),
        `${node.id}: la cabecera no es un texto no vacío`,
      );
      for (const key of LIMIT_KEYS) {
        check(!(key in node) || isSize(node[key]), `${node.id}: \`${key}\` no es un tamaño válido`);
      }
      check(
        (node.minimumWidth ?? 0) <= (node.maximumWidth ?? Infinity) &&
          (node.minimumHeight ?? 0) <= (node.maximumHeight ?? Infinity),
        `${node.id}: un tamaño mínimo supera a su máximo`,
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
  check(Object.isFrozen(state.windows), 'la lista de ventanas no es inmutable');
  if (state.root) visit(state.root);
  for (const item of state.windows) {
    check(Object.isFrozen(item), `${item.id}: la ventana no es inmutable`);
    check(!nodeIds.has(item.id), `${item.id}: id de nodo repetido`);
    nodeIds.add(item.id);
    check([item.x, item.y, item.width, item.height].every(Number.isFinite), `${item.id}: medidas no válidas`);
    check(item.width > 0 && item.height > 0, `${item.id}: ventana sin tamaño`);
    check(!('popout' in item) || item.popout === true, `${item.id}: \`popout\` está y no es \`true\``);
    visit(item.root);
  }

  if (groupIds.size > 0) {
    const { activeGroupId } = state;
    check(groupIds.has(activeGroupId), 'el grupo con el foco no existe');
    const owner = state.windows.findIndex(
      (item) => activeGroupId !== null && indexLayout(item.root).nodes.has(activeGroupId),
    );
    check(owner === -1 || owner === state.windows.length - 1, 'la ventana del grupo con el foco no es la última');
  } else {
    check(state.activeGroupId === null, 'hay un grupo con el foco en un layout vacío');
  }
  check(
    state.maximizedGroupId === null || state.maximizedGroupId === state.activeGroupId,
    'el grupo maximizado no es el que tiene el foco',
  );
  return found;
}
