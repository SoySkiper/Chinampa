/**
 * Comandos del layout. Un comando es un objeto de datos planos que describe
 * un cambio, y `applyCommand` calcula el estado que resulta. Es la única
 * forma de cambiar un layout.
 */

import {
  BOUNDS_KEYS,
  GROUP_OPTION_KEYS,
  LayoutError,
  createBranch,
  createGroup,
  createIdSource,
  createPanel,
  createState,
  createWindow,
  defaultBounds,
  findBranch,
  findGroup,
  findNode,
  findPanel,
  findWindow,
  getGroups,
  getWindowOf,
  indexLayout,
  isRecord,
  isSize,
  readBounds,
  readGroupOptions,
} from './layout.js';
import { deserializeLayout } from './serialize.js';

/** @typedef {import('./layout.js').GroupNode} GroupNode */
/** @typedef {import('./layout.js').GroupOptions} GroupOptions */
/** @typedef {import('./layout.js').IdSource} IdSource */
/** @typedef {import('./layout.js').LayoutNode} LayoutNode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */
/** @typedef {import('./layout.js').LayoutWindow} LayoutWindow */
/** @typedef {import('./layout.js').WindowBounds} WindowBounds */
/** @typedef {import('./layout.js').NewPanel} NewPanel */
/** @typedef {import('./layout.js').Orientation} Orientation */
/** @typedef {import('./serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./layout.js').PanelLocation} PanelLocation */
/** @typedef {import('./layout.js').PanelState} PanelState */

/**
 * Dónde queda un panel o un grupo respecto a su destino.
 *
 * - `center`: dentro del grupo de destino, con los demás paneles.
 * - `left`, `right`, `top`, `bottom`: en un hueco nuevo a ese lado del destino.
 * - `window`: en una ventana nueva, que flota sobre el layout o, con
 *   `popout`, pide una propia del navegador.
 *
 * @typedef {'center' | 'left' | 'right' | 'top' | 'bottom' | 'window'} LayoutPosition
 */

/**
 * @typedef {Object} LayoutTarget
 * @property {string} [groupId] Grupo de destino. Sin él, el destino es el
 *   grupo activo si `position` es `center`, y el layout entero si es un borde.
 * @property {string} [windowId] Con un borde y sin `groupId`: el destino es
 *   todo lo que hay en esa ventana, en lugar del layout principal.
 * @property {LayoutPosition} [position] Por defecto, `center`.
 * @property {number} [index] Solo con `center`: posición entre los paneles
 *   del grupo de destino. Por defecto, al final.
 * @property {Partial<WindowBounds>} [bounds] Solo con `window`: sitio y
 *   tamaño de la ventana nueva. Las medidas que falten se eligen solas.
 * @property {boolean} [popout] Solo con `window`: con `true`, la ventana es
 *   popout y sus medidas son de pantalla; si no, flota sobre el layout. Vale
 *   también para lo que ya es todo lo que hay en su ventana, que se queda en
 *   ella: es la forma de sacarla del dock o de traerla de vuelta.
 * @property {GroupOptions} [group] Opciones del grupo que se estrena con el
 *   comando: su cabecera y sus límites de tamaño. Solo cuentan si el comando
 *   crea un grupo, como un panel que va a un lado, a una ventana o a un
 *   layout vacío. Un grupo que se mueve conserva las suyas.
 * @property {number} [size] Solo con un borde: parte del destino que se
 *   queda el hueco nuevo, mayor que 0 y menor que 1. El destino es el grupo
 *   de `groupId` o, sin él, el layout entero o la ventana. Por defecto, la
 *   mitad de un grupo, y de un layout que ya reparte en ese eje, lo mismo
 *   que la media de sus huecos.
 */

/**
 * Propiedades de un panel que se quieren cambiar. Una propiedad con valor
 * `undefined` se quita.
 *
 * @typedef {Partial<Omit<PanelState, 'id'>>} PanelChanges
 */

/**
 * Añade un panel. Sin `target`, va al grupo activo.
 *
 * @typedef {Object} AddPanelCommand
 * @property {'addPanel'} type
 * @property {NewPanel} panel
 * @property {LayoutTarget} [target]
 * @property {boolean} [activate] Con `false`, el panel no pasa a estar a la
 *   vista ni su grupo recibe el foco. Por defecto, `true`.
 */

/**
 * Quita un panel. Si era el único de su grupo, el grupo desaparece.
 *
 * @typedef {Object} RemovePanelCommand
 * @property {'removePanel'} type
 * @property {string} panelId
 */

/**
 * Mueve un panel. Queda a la vista y su grupo recibe el foco.
 *
 * @typedef {Object} MovePanelCommand
 * @property {'movePanel'} type
 * @property {string} panelId
 * @property {LayoutTarget} [target]
 */

/**
 * Cambia propiedades de un panel, como el título o los parámetros.
 *
 * @typedef {Object} UpdatePanelCommand
 * @property {'updatePanel'} type
 * @property {string} panelId
 * @property {PanelChanges} changes
 */

/**
 * Mueve un grupo con todos sus paneles. Con `center`, sus paneles pasan al
 * grupo de destino. Con `window`, si el grupo ya es todo lo que hay en su
 * ventana, se queda en ella y solo cambian las medidas que se pidan.
 *
 * @typedef {Object} MoveGroupCommand
 * @property {'moveGroup'} type
 * @property {string} groupId
 * @property {LayoutTarget} [target]
 */

/**
 * Intercambia dos paneles: cada uno pasa a ocupar el sitio del otro, en su
 * grupo y entre sus pestañas. Los grupos no cambian. `panelId` queda a la
 * vista y su grupo recibe el foco.
 *
 * @typedef {Object} SwapPanelsCommand
 * @property {'swapPanels'} type
 * @property {string} panelId
 * @property {string} withPanelId
 */

/**
 * Intercambia dos grupos de sitio, cada uno con todos sus paneles. El reparto
 * del espacio no cambia: cada grupo ocupa el hueco que tenía el otro.
 * `groupId` recibe el foco.
 *
 * @typedef {Object} SwapGroupsCommand
 * @property {'swapGroups'} type
 * @property {string} groupId
 * @property {string} withGroupId
 */

/**
 * Opciones de un grupo que se quieren cambiar. Una opción con valor
 * `undefined` se quita, y el grupo vuelve a usar el valor por defecto.
 *
 * @typedef {Partial<GroupOptions>} GroupChanges
 */

/**
 * Cambia opciones de un grupo, como su cabecera.
 *
 * @typedef {Object} UpdateGroupCommand
 * @property {'updateGroup'} type
 * @property {string} groupId
 * @property {GroupChanges} changes
 */

/**
 * Quita un grupo con todos sus paneles.
 *
 * @typedef {Object} RemoveGroupCommand
 * @property {'removeGroup'} type
 * @property {string} groupId
 */

/**
 * Pone un panel a la vista y da el foco a su grupo.
 *
 * @typedef {Object} SetActivePanelCommand
 * @property {'setActivePanel'} type
 * @property {string} panelId
 */

/**
 * @typedef {Object} SetActiveGroupCommand
 * @property {'setActiveGroup'} type
 * @property {string} groupId
 */

/**
 * Fija los pesos de los hijos de una rama. Es lo que usa la vista cuando el
 * usuario arrastra un sash.
 *
 * @typedef {Object} SetSizesCommand
 * @property {'setSizes'} type
 * @property {string} branchId
 * @property {readonly number[]} sizes Un peso por hijo.
 */

/**
 * Lo que se quiere cambiar de una ventana: sus medidas y si es popout.
 *
 * @typedef {Partial<WindowBounds> & { popout?: boolean }} WindowChanges
 */

/**
 * Mueve una ventana, le cambia el tamaño o la pasa de flotar sobre el layout
 * a popout, y al revés. Las medidas no se traducen solas: las de una ventana
 * popout son de pantalla, y las de una que flota, del layout.
 *
 * @typedef {Object} UpdateWindowCommand
 * @property {'updateWindow'} type
 * @property {string} windowId
 * @property {WindowChanges} changes
 */

/**
 * Quita una ventana con todo lo que tiene. Si en ella estaba el grupo con el
 * foco, lo recibe el primero del layout principal o, si no queda ninguno, el
 * de la ventana que queda más arriba.
 *
 * @typedef {Object} RemoveWindowCommand
 * @property {'removeWindow'} type
 * @property {string} windowId
 */

/**
 * Maximiza un grupo: le da el foco y lo deja como el único a la vista, con
 * todo el sitio. El layout no cambia, y vuelve a verse entero con
 * `restoreGroup`, en cuanto el foco pasa a otro grupo o cuando el grupo se
 * mueve o se intercambia con otro: lo que se recoloca, se ve en su sitio.
 *
 * El único grupo de un layout sin ventanas ya lo ocupa entero: recibe el
 * foco, pero no pasa a estar maximizado.
 *
 * @typedef {Object} MaximizeGroupCommand
 * @property {'maximizeGroup'} type
 * @property {string} groupId
 */

/**
 * Devuelve a su sitio el grupo maximizado. Si no hay ninguno, no cambia nada.
 *
 * @typedef {Object} RestoreGroupCommand
 * @property {'restoreGroup'} type
 */

/**
 * Sustituye el layout entero por uno guardado o escrito a mano. Los grupos
 * que conserven su id se consideran los mismos.
 *
 * @typedef {Object} LoadCommand
 * @property {'load'} type
 * @property {LayoutInput} layout
 */

/**
 * @typedef {AddPanelCommand | RemovePanelCommand | MovePanelCommand | SwapPanelsCommand
 *   | UpdatePanelCommand | MoveGroupCommand | SwapGroupsCommand | UpdateGroupCommand
 *   | RemoveGroupCommand | SetActivePanelCommand | SetActiveGroupCommand | SetSizesCommand
 *   | UpdateWindowCommand | RemoveWindowCommand | MaximizeGroupCommand | RestoreGroupCommand
 *   | LoadCommand} LayoutCommand
 */

/**
 * @typedef {Object} ResolvedTarget
 * @property {GroupNode | undefined} group Solo falta si el destino es un
 *   árbol entero, una ventana nueva o un layout vacío.
 * @property {LayoutWindow | undefined} window Ventana cuyo árbol entero es
 *   el destino.
 * @property {LayoutPosition} position
 * @property {number | undefined} index
 * @property {unknown} bounds Medidas de la ventana nueva, sin validar.
 * @property {boolean} popout Si la ventana nueva es popout.
 * @property {GroupOptions | undefined} options Opciones del grupo que se
 *   cree, ya validadas.
 * @property {number | undefined} size Parte del destino para el hueco nuevo.
 */

/**
 * Los árboles de un layout: el principal y el de cada ventana. Un
 * `LayoutState` lo es.
 *
 * @typedef {Object} Forest
 * @property {LayoutNode | null} root
 * @property {readonly LayoutWindow[]} windows
 */

const POSITIONS = ['center', 'left', 'right', 'top', 'bottom', 'window'];
const PANEL_FIELDS = /** @type {const} */ (['component', 'title', 'params']);

const POPOUT_MESSAGE = '`popout` tiene que ser `true` o `false`';

/** @param {string} message */
const invalid = (message) => new LayoutError('invalid-command', message);

/** @param {LayoutPosition} position */
const isBefore = (position) => position === 'left' || position === 'top';

/**
 * @param {LayoutPosition} position Un borde.
 * @returns {Orientation}
 */
const orientationOf = (position) => (position === 'left' || position === 'right' ? 'horizontal' : 'vertical');

/**
 * @template T
 * @param {readonly T[]} items
 * @param {number} index
 * @param {...T} added
 * @returns {T[]}
 */
const insertAt = (items, index, ...added) => [...items.slice(0, index), ...added, ...items.slice(index)];

/**
 * Posición en la que insertar en una lista de `length` elementos.
 *
 * @param {number | undefined} index
 * @param {number} length
 */
function insertionIndex(index, length) {
  if (typeof index !== 'number' || Number.isNaN(index)) return length;
  return Math.max(0, Math.min(Math.round(index), length));
}

/**
 * @param {LayoutState} state
 * @returns {IdSource}
 */
function idsFor(state) {
  return createIdSource(
    state.nextId,
    (id) => findNode(state, id) !== undefined || findWindow(state, id) !== undefined,
    (id) => findPanel(state, id) !== undefined,
  );
}

/**
 * Estado que resulta de un comando. Si nada ha cambiado, es `previous`.
 *
 * @param {LayoutState} previous
 * @param {Forest} forest
 * @param {string | null} activeGroupId
 * @param {number} nextId
 * @param {string | null} [maximizedGroupId] Por defecto, el que ya lo
 *   estaba, que deja de estarlo si el foco pasa a otro grupo.
 * @returns {LayoutState}
 */
function finish(previous, forest, activeGroupId, nextId, maximizedGroupId = previous.maximizedGroupId) {
  const state = createState(forest.root, activeGroupId, nextId, forest.windows, maximizedGroupId);
  const unchanged =
    state.root === previous.root &&
    state.windows === previous.windows &&
    state.activeGroupId === previous.activeGroupId &&
    state.maximizedGroupId === previous.maximizedGroupId &&
    state.nextId === previous.nextId;
  return unchanged ? previous : state;
}

/**
 * @param {LayoutState} state
 * @param {unknown} groupId
 * @returns {GroupNode}
 */
function requireGroup(state, groupId) {
  const group = typeof groupId === 'string' ? findGroup(state, groupId) : undefined;
  if (!group) throw new LayoutError('unknown-group', `No hay ningún grupo con el id "${groupId}"`);
  return group;
}

/**
 * @param {LayoutState} state
 * @param {unknown} panelId
 * @returns {PanelLocation}
 */
function requirePanel(state, panelId) {
  const location = typeof panelId === 'string' ? findPanel(state, panelId) : undefined;
  if (!location) throw new LayoutError('unknown-panel', `No hay ningún panel con el id "${panelId}"`);
  return location;
}

/**
 * @param {LayoutState} state
 * @param {unknown} windowId
 * @returns {LayoutWindow}
 */
function requireWindow(state, windowId) {
  const found = typeof windowId === 'string' ? findWindow(state, windowId) : undefined;
  if (!found) throw new LayoutError('unknown-window', `No hay ninguna ventana con el id "${windowId}"`);
  return found;
}

/**
 * Valida unas opciones de grupo que vienen en un comando.
 *
 * @param {unknown} data
 * @param {GroupOptions} [base] Opciones sobre las que se aplican.
 * @returns {GroupOptions}
 */
function readOptions(data, base) {
  if (!isRecord(data)) throw invalid('Las opciones de un grupo tienen que ser un objeto');
  for (const key of Object.keys(data)) {
    if (!GROUP_OPTION_KEYS.some((option) => option === key)) {
      throw invalid(`Un grupo no admite la opción "${key}"`);
    }
  }
  return readGroupOptions({ ...base, ...data }, 'invalid-command');
}

/**
 * @param {LayoutState} state
 * @param {LayoutTarget} [target]
 * @returns {ResolvedTarget}
 */
function resolveTarget(state, target = {}) {
  if (!isRecord(target)) throw invalid('`target` tiene que ser un objeto');

  const { groupId, windowId, position = 'center', index, bounds, popout, size } = target;
  if (!POSITIONS.includes(position)) throw invalid(`Posición desconocida: "${position}"`);
  if (popout !== undefined && typeof popout !== 'boolean') throw invalid(POPOUT_MESSAGE);
  if (size !== undefined && !(isSize(size) && size > 0 && size < 1)) {
    throw invalid('`size` tiene que ser un número mayor que 0 y menor que 1');
  }
  const options = target.group === undefined ? undefined : readOptions(target.group);

  let group;
  let owner;
  if (position === 'window') {
    // Una ventana nueva no tiene destino que buscar.
  } else if (groupId !== undefined) {
    group = requireGroup(state, groupId);
  } else if (windowId !== undefined) {
    if (position === 'center') throw invalid('Con `windowId`, `position` tiene que ser un borde');
    owner = requireWindow(state, windowId);
  } else if (position === 'center' && state.activeGroupId !== null) {
    group = requireGroup(state, state.activeGroupId);
  }
  return { group, window: owner, position, index, bounds, popout: popout === true, options, size };
}

/**
 * Sustituye el nodo `id` de un árbol por lo que devuelva `replace` (`null`
 * lo quita) y vuelve a normalizar sus ancestros. El resto del árbol se
 * comparte.
 *
 * @param {LayoutNode | null} root
 * @param {string} id
 * @param {(node: LayoutNode) => LayoutNode | null} replace
 * @returns {LayoutNode | null}
 */
function replaceInTree(root, id, replace) {
  if (!root) return null;
  if (root.id === id) return replace(root);
  if (root.type === 'group') return root;

  let changed = false;
  const children = root.children.map((child) => {
    const next = replaceInTree(child, id, replace);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? createBranch(root.id, root.orientation, children, root.sizes) : root;
}

/**
 * Sustituye el nodo `id`, esté en el árbol principal o en el de una ventana.
 * Una ventana que se queda sin nada desaparece.
 *
 * @param {Forest} forest
 * @param {string} id
 * @param {(node: LayoutNode) => LayoutNode | null} replace
 * @returns {Forest} El mismo objeto si nada ha cambiado.
 */
function replaceNode(forest, id, replace) {
  const root = replaceInTree(forest.root, id, replace);
  if (root !== forest.root) return { root, windows: forest.windows };

  let changed = false;
  /** @type {LayoutWindow[]} */
  const windows = [];
  for (const item of forest.windows) {
    const next = replaceInTree(item.root, id, replace);
    if (next !== item.root) changed = true;
    if (next) windows.push(next === item.root ? item : createWindow(item.id, next, item));
  }
  return changed ? { root, windows } : forest;
}

/**
 * @param {Forest} forest
 * @param {LayoutWindow} changed Ventana que sustituye a la que tiene su id.
 * @returns {Forest} El mismo objeto si esa ventana ya está en él.
 */
function withWindow(forest, changed) {
  if (forest.windows.includes(changed)) return forest;
  return { root: forest.root, windows: forest.windows.map((item) => (item.id === changed.id ? changed : item)) };
}

/**
 * `item` con las medidas que se piden, o la misma ventana si ya las tiene.
 *
 * @param {LayoutWindow} item
 * @param {unknown} bounds Sin validar. Las que falten se quedan como están.
 * @param {boolean} [popout] Si pasa a ser popout o deja de serlo. Sin él, se
 *   queda como está.
 */
function resizeWindow(item, bounds, popout = item.popout === true) {
  const next = readBounds(bounds, item, 'invalid-command');
  const same = popout === (item.popout === true) && BOUNDS_KEYS.every((key) => next[key] === item[key]);
  return same ? item : createWindow(item.id, item.root, { ...next, popout });
}

/**
 * Abre una ventana nueva con `node`, por encima de las demás.
 *
 * @param {Forest} forest Árboles que no contienen a `node`.
 * @param {LayoutNode} node
 * @param {unknown} bounds Sin validar. Las que falten se eligen solas.
 * @param {boolean} popout
 * @param {IdSource} ids
 * @returns {Forest}
 */
function openWindow(forest, node, bounds, popout, ids) {
  const measured = readBounds(bounds, defaultBounds(forest.windows.length), 'invalid-command');
  const opened = createWindow(ids.node('w'), node, { ...measured, popout });
  return { root: forest.root, windows: [...forest.windows, opened] };
}

/**
 * Coloca `node` a un lado del nodo `targetId`, o en un borde del layout
 * entero si `targetId` es `undefined`.
 *
 * @param {LayoutNode | null} root Árbol que no contiene a `node`.
 * @param {string | undefined} targetId
 * @param {LayoutNode} node
 * @param {LayoutPosition} position Un borde.
 * @param {IdSource} ids
 * @param {number} [share] Parte del destino que se queda `node`, entre 0 y 1.
 * @returns {LayoutNode | null}
 */
function insertNode(root, targetId, node, position, ids, share) {
  if (!root) return node;

  const orientation = orientationOf(position);
  const before = isBefore(position);
  const part = share ?? 0.5;
  /** @param {LayoutNode} other */
  const pairWith = (other) =>
    createBranch(
      ids.node('b'),
      orientation,
      before ? [node, other] : [other, node],
      share === undefined ? [1, 1] : before ? [part, 1 - part] : [1 - part, part],
    );

  if (targetId === undefined) {
    if (root.type !== 'branch' || root.orientation !== orientation) return pairWith(root);

    // La raíz ya reparte en ese eje: el hueco nuevo recibe la media de los
    // demás o, si se pide una parte, la que deja a los demás con el resto.
    const total = root.sizes.reduce((sum, value) => sum + value, 0);
    const size = share === undefined ? total / root.sizes.length : (total * share) / (1 - share);
    const at = before ? 0 : root.children.length;
    return createBranch(root.id, orientation, insertAt(root.children, at, node), insertAt(root.sizes, at, size));
  }

  const parent = indexLayout(root).parents.get(targetId);
  if (!parent || parent.orientation !== orientation) return replaceInTree(root, targetId, pairWith);

  // La rama del destino ya reparte en ese eje: el destino cede parte de su
  // hueco, la mitad si no se pide otra.
  const targetIndex = parent.children.findIndex((child) => child.id === targetId);
  const whole = parent.sizes[targetIndex];
  const sizes = insertAt(parent.sizes, targetIndex, whole * (before ? part : 1 - part));
  sizes[targetIndex + 1] = whole * (before ? 1 - part : part);
  const children = insertAt(parent.children, before ? targetIndex : targetIndex + 1, node);
  return replaceInTree(root, parent.id, () => createBranch(parent.id, orientation, children, sizes));
}

/**
 * Coloca `node` a un lado de su destino: un grupo, todo lo que hay en una
 * ventana o, sin ninguno de los dos, el layout principal.
 *
 * @param {Forest} forest Árboles que no contienen a `node`.
 * @param {LayoutNode} node
 * @param {ResolvedTarget} target Con un borde en `position`.
 * @param {IdSource} ids
 * @returns {Forest}
 */
function place(forest, node, { group, window: target, position, size }, ids) {
  // Por id: quitar `node` de su sitio puede haber cambiado el objeto de la ventana.
  const owner = forest.windows.find((item) =>
    group ? indexLayout(item.root).nodes.has(group.id) : item.id === target?.id,
  );
  if (!owner) return { root: insertNode(forest.root, group?.id, node, position, ids, size), windows: forest.windows };

  const root = /** @type {LayoutNode} */ (insertNode(owner.root, group?.id, node, position, ids, size));
  return withWindow(forest, createWindow(owner.id, root, owner));
}

/**
 * `true` si `node` ya ocupa el sitio al que se le quiere mover.
 *
 * @param {LayoutState} state
 * @param {LayoutNode} node
 * @param {ResolvedTarget} target Con un borde en `position`.
 */
function isAlreadyAt(state, node, { group, window: target, position }) {
  const tree = getWindowOf(state, node.id)?.root ?? state.root;
  if (!tree) return false;

  const parent = indexLayout(tree).parents.get(node.id);
  if (!parent || parent.orientation !== orientationOf(position)) return false;

  const before = isBefore(position);
  const index = parent.children.indexOf(node);
  if (!group) {
    return parent === (target ? target.root : state.root) && index === (before ? 0 : parent.children.length - 1);
  }
  return parent.children[before ? index + 1 : index - 1]?.id === group.id;
}

/**
 * Grupo que recibe el foco si `group` desaparece: el siguiente en orden de
 * lectura o, si era el último, el anterior.
 *
 * @param {LayoutState} state
 * @param {GroupNode} group
 */
function neighborOf(state, group) {
  const groups = getGroups(state);
  const index = groups.indexOf(group);
  return (groups[index + 1] ?? groups[index - 1])?.id ?? null;
}

/**
 * `group` sin el panel de la posición `index`, o `null` si era el único. Si
 * ese panel estaba a la vista, pasa a estarlo el que ocupa su sitio.
 *
 * @param {GroupNode} group
 * @param {number} index
 */
function withoutPanel(group, index) {
  if (group.panels.length === 1) return null;

  const panels = group.panels.filter((_, position) => position !== index);
  const wasActive = group.panels[index].id === group.activePanelId;
  const activePanelId = wasActive ? panels[Math.min(index, panels.length - 1)].id : group.activePanelId;
  return createGroup(group.id, panels, activePanelId, group);
}

/**
 * @param {LayoutState} state
 * @param {GroupNode} group
 */
function removeGroupNode(state, group) {
  const activeGroupId = state.activeGroupId === group.id ? neighborOf(state, group) : state.activeGroupId;
  return finish(state, replaceNode(state, group.id, () => null), activeGroupId, state.nextId);
}

/**
 * Mueve un grupo entero. Si estaba maximizado y cambia de sitio, deja de
 * estarlo: el layout se ve con el grupo donde ha quedado.
 *
 * @param {LayoutState} state
 * @param {GroupNode} source
 * @param {ResolvedTarget} target
 */
function moveGroupNode(state, source, target) {
  const { group, window: owner, position, index } = target;

  if (position === 'window') {
    // Si el grupo ya es todo lo que hay en su ventana, se queda en ella, que
    // pasa a ser de la clase que se pide.
    const own = getWindowOf(state, source.id);
    if (own?.root === source) {
      const resized = resizeWindow(own, target.bounds, target.popout);
      return finish(state, withWindow(state, resized), source.id, state.nextId, null);
    }

    const ids = idsFor(state);
    const forest = replaceNode(state, source.id, () => null);
    const opened = openWindow(forest, source, target.bounds, target.popout, ids);
    return finish(state, opened, source.id, ids.next(), null);
  }

  if (position === 'center') {
    const destination = /** @type {GroupNode} */ (group);
    if (destination === source) return finish(state, state, source.id, state.nextId);

    const panels = insertAt(destination.panels, insertionIndex(index, destination.panels.length), ...source.panels);
    const merged = createGroup(destination.id, panels, source.activePanelId, destination);
    const forest = replaceNode(state, source.id, () => null);
    return finish(state, replaceNode(forest, destination.id, () => merged), destination.id, state.nextId);
  }

  // A un lado de sí mismo, o de la ventana en la que no hay nada más.
  if (group === source || owner?.root === source || isAlreadyAt(state, source, target)) {
    return finish(state, state, source.id, state.nextId);
  }

  const ids = idsFor(state);
  const forest = replaceNode(state, source.id, () => null);
  return finish(state, place(forest, source, target, ids), source.id, ids.next(), null);
}

/**
 * @param {LayoutState} state
 * @param {AddPanelCommand} command
 */
function addPanel(state, command) {
  const target = resolveTarget(state, command.target);
  const { group, position, index } = target;
  const ids = idsFor(state);
  const panel = createPanel(command.panel, ids.panel, 'invalid-command');
  if (findPanel(state, panel.id)) {
    throw new LayoutError('duplicate-id', `Ya hay un panel con el id "${panel.id}"`);
  }
  const activate = command.activate ?? true;

  if (group && position === 'center') {
    const panels = insertAt(group.panels, insertionIndex(index, group.panels.length), panel);
    const next = createGroup(group.id, panels, activate ? panel.id : group.activePanelId, group);
    const forest = replaceNode(state, group.id, () => next);
    return finish(state, forest, activate ? group.id : state.activeGroupId, ids.next());
  }

  const created = createGroup(ids.node('g'), [panel], panel.id, target.options);
  const forest =
    position === 'window'
      ? openWindow(state, created, target.bounds, target.popout, ids)
      : place(state, created, target, ids);
  return finish(state, forest, activate ? created.id : state.activeGroupId, ids.next());
}

/**
 * @param {LayoutState} state
 * @param {RemovePanelCommand} command
 */
function removePanel(state, command) {
  const { group, index } = requirePanel(state, command.panelId);
  const rest = withoutPanel(group, index);
  if (!rest) return removeGroupNode(state, group);

  return finish(state, replaceNode(state, group.id, () => rest), state.activeGroupId, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {MovePanelCommand} command
 */
function movePanel(state, command) {
  const { panel, group: source, index: from } = requirePanel(state, command.panelId);
  const target = resolveTarget(state, command.target);
  const { position, index } = target;

  // Mover el único panel de un grupo es mover el grupo, que así conserva su id.
  const rest = withoutPanel(source, from);
  if (!rest) return moveGroupNode(state, source, target);

  if (position === 'center') {
    const destination = /** @type {GroupNode} */ (target.group);

    if (destination === source) {
      const to = insertionIndex(index, rest.panels.length);
      // Ya está en ese sitio y a la vista: solo falta dar el foco a su grupo.
      if (to === from && source.activePanelId === panel.id) {
        return finish(state, state, source.id, state.nextId);
      }

      const reordered = createGroup(source.id, insertAt(rest.panels, to, panel), panel.id, source);
      return finish(state, replaceNode(state, source.id, () => reordered), source.id, state.nextId);
    }

    const panels = insertAt(destination.panels, insertionIndex(index, destination.panels.length), panel);
    const joined = createGroup(destination.id, panels, panel.id, destination);
    const forest = replaceNode(state, source.id, () => rest);
    return finish(state, replaceNode(forest, destination.id, () => joined), destination.id, state.nextId);
  }

  const ids = idsFor(state);
  const created = createGroup(ids.node('g'), [panel], panel.id, target.options);
  const forest = replaceNode(state, source.id, () => rest);
  const placed =
    position === 'window'
      ? openWindow(forest, created, target.bounds, target.popout, ids)
      : place(forest, created, target, ids);
  return finish(state, placed, created.id, ids.next());
}

/**
 * @param {LayoutState} state
 * @param {UpdatePanelCommand} command
 */
function updatePanel(state, command) {
  const { panel, group, index } = requirePanel(state, command.panelId);
  const { changes } = command;
  if (!isRecord(changes) || 'id' in changes) {
    throw invalid('`changes` tiene que ser un objeto sin `id`: el id de un panel no cambia');
  }

  const next = createPanel({ ...panel, ...changes }, () => panel.id, 'invalid-command');
  if (PANEL_FIELDS.every((field) => next[field] === panel[field])) return state;

  const panels = group.panels.map((item, position) => (position === index ? next : item));
  const updated = createGroup(group.id, panels, group.activePanelId, group);
  return finish(state, replaceNode(state, group.id, () => updated), state.activeGroupId, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {UpdateGroupCommand} command
 */
function updateGroup(state, command) {
  const group = requireGroup(state, command.groupId);
  const options = readOptions(command.changes, group);
  if (GROUP_OPTION_KEYS.every((key) => options[key] === group[key])) return state;

  const updated = createGroup(group.id, group.panels, group.activePanelId, options);
  return finish(state, replaceNode(state, group.id, () => updated), state.activeGroupId, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {SetActivePanelCommand} command
 */
function setActivePanel(state, command) {
  const { group } = requirePanel(state, command.panelId);
  if (group.activePanelId === command.panelId) return finish(state, state, group.id, state.nextId);

  const updated = createGroup(group.id, group.panels, command.panelId, group);
  return finish(state, replaceNode(state, group.id, () => updated), group.id, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {SwapPanelsCommand} command
 */
function swapPanels(state, command) {
  const { panel, group: source } = requirePanel(state, command.panelId);
  const { panel: other, group: destination } = requirePanel(state, command.withPanelId);
  // Consigo mismo no hay nada que intercambiar: queda a la vista y con el foco.
  if (panel === other) return setActivePanel(state, { type: 'setActivePanel', panelId: panel.id });

  /** @param {GroupNode} group Uno de los dos grupos, con cada panel en el sitio del otro. */
  const swapIn = (group) => {
    const panels = group.panels.map((item) => (item === panel ? other : item === other ? panel : item));
    // Donde estaba `panel`, el otro hereda que estuviera a la vista.
    const inherited = group.activePanelId === panel.id ? other.id : group.activePanelId;
    return createGroup(group.id, panels, group === destination ? panel.id : inherited, group);
  };

  let forest = replaceNode(state, destination.id, () => swapIn(destination));
  if (source !== destination) forest = replaceNode(forest, source.id, () => swapIn(source));
  return finish(state, forest, destination.id, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {SwapGroupsCommand} command
 */
function swapGroups(state, command) {
  const first = requireGroup(state, command.groupId);
  const second = requireGroup(state, command.withGroupId);

  /**
   * @param {LayoutNode} node
   * @returns {LayoutNode}
   */
  const swapIn = (node) => {
    if (node === first) return second;
    if (node === second) return first;
    if (node.type === 'group') return node;

    const children = node.children.map(swapIn);
    const changed = children.some((child, index) => child !== node.children[index]);
    // Con los mismos hijos que antes, la rama no se queda sin ninguno.
    return changed
      ? /** @type {LayoutNode} */ (createBranch(node.id, node.orientation, children, node.sizes))
      : node;
  };

  // Cada grupo puede estar en un árbol distinto.
  const windows = state.windows.map((item) => {
    const root = swapIn(item.root);
    return root === item.root ? item : createWindow(item.id, root, item);
  });
  const moved = windows.some((item, index) => item !== state.windows[index]);
  const forest = { root: state.root && swapIn(state.root), windows: moved ? windows : state.windows };
  // Dos grupos que cambian de sitio se ven en su sitio, no maximizados.
  return finish(state, forest, first.id, state.nextId, first === second ? undefined : null);
}

/**
 * @param {LayoutState} state
 * @param {SetSizesCommand} command
 */
function setSizes(state, command) {
  const branch = typeof command.branchId === 'string' ? findBranch(state, command.branchId) : undefined;
  if (!branch) {
    throw new LayoutError('unknown-branch', `No hay ninguna rama con el id "${command.branchId}"`);
  }

  const { sizes } = command;
  if (!Array.isArray(sizes) || sizes.length !== branch.children.length || !sizes.every(isSize)) {
    throw invalid(`La rama "${branch.id}" necesita ${branch.children.length} pesos, finitos y no negativos`);
  }
  if (sizes.every((size, index) => size === branch.sizes[index])) return state;

  const resized = createBranch(branch.id, branch.orientation, branch.children, sizes);
  return finish(state, replaceNode(state, branch.id, () => resized), state.activeGroupId, state.nextId);
}

/**
 * @param {LayoutState} state
 * @param {UpdateWindowCommand} command
 */
function updateWindow(state, command) {
  const found = requireWindow(state, command.windowId);
  const { changes } = command;
  if (!isRecord(changes)) throw invalid('`changes` tiene que ser un objeto');
  for (const key of Object.keys(changes)) {
    if (key !== 'popout' && !BOUNDS_KEYS.some((name) => name === key)) {
      throw invalid(`Una ventana no admite la propiedad "${key}"`);
    }
  }
  const { popout } = changes;
  if (popout !== undefined && typeof popout !== 'boolean') throw invalid(POPOUT_MESSAGE);

  const updated = resizeWindow(found, changes, popout);
  return finish(state, withWindow(state, updated), state.activeGroupId, state.nextId);
}

/**
 * Aplica un comando y devuelve el estado que resulta. No modifica `state`.
 * Si el comando no cambia nada, devuelve el mismo objeto `state`.
 *
 * Lanza `LayoutError` si el comando no es válido o nombra algo que no está
 * en el layout.
 *
 * @param {LayoutState} state
 * @param {LayoutCommand} command
 * @returns {LayoutState}
 */
export function applyCommand(state, command) {
  if (typeof command !== 'object' || command === null) {
    throw invalid('Un comando tiene que ser un objeto');
  }

  switch (command.type) {
    case 'addPanel':
      return addPanel(state, command);
    case 'removePanel':
      return removePanel(state, command);
    case 'movePanel':
      return movePanel(state, command);
    case 'swapPanels':
      return swapPanels(state, command);
    case 'updatePanel':
      return updatePanel(state, command);
    case 'moveGroup':
      return moveGroupNode(state, requireGroup(state, command.groupId), resolveTarget(state, command.target));
    case 'swapGroups':
      return swapGroups(state, command);
    case 'updateGroup':
      return updateGroup(state, command);
    case 'removeGroup':
      return removeGroupNode(state, requireGroup(state, command.groupId));
    case 'setActivePanel':
      return setActivePanel(state, command);
    case 'setActiveGroup':
      return finish(state, state, requireGroup(state, command.groupId).id, state.nextId);
    case 'setSizes':
      return setSizes(state, command);
    case 'updateWindow':
      return updateWindow(state, command);
    case 'removeWindow': {
      const removed = requireWindow(state, command.windowId);
      const windows = state.windows.filter((item) => item !== removed);
      return finish(state, { root: state.root, windows }, state.activeGroupId, state.nextId);
    }
    case 'maximizeGroup': {
      const group = requireGroup(state, command.groupId);
      // El único grupo de un layout sin ventanas ya tiene todo el sitio.
      const alone = state.root === group && state.windows.length === 0;
      return finish(state, state, group.id, state.nextId, alone ? null : group.id);
    }
    case 'restoreGroup':
      return finish(state, state, state.activeGroupId, state.nextId, null);
    case 'load':
      return deserializeLayout(command.layout);
    default:
      throw invalid(`Comando desconocido: "${/** @type {{ type?: unknown }} */ (command).type}"`);
  }
}
