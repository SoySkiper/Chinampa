/**
 * Estado del layout: un árbol de datos planos, inmutable y serializable.
 * Funciones puras, sin DOM.
 *
 * Un layout es un árbol principal y cero o más ventanas, cada una con su
 * propio árbol: flotan encima del principal o, las que son popout, piden una
 * ventana del navegador. Todos están siempre normalizados:
 * - Un grupo tiene al menos un panel, y su panel activo es uno de ellos.
 * - Una rama tiene al menos dos hijos.
 * - Ningún hijo de una rama es otra rama con su misma orientación.
 * - Una ventana tiene al menos un grupo.
 *
 * Nada se modifica: cada cambio crea nodos nuevos para el camino afectado y
 * comparte el resto del árbol. Por eso basta comparar con `===` para saber si
 * una parte ha cambiado.
 */

/**
 * - `horizontal`: los hijos van uno al lado de otro.
 * - `vertical`: los hijos van apilados.
 *
 * @typedef {'horizontal' | 'vertical'} Orientation
 */

/**
 * - `unknown-panel`, `unknown-group`, `unknown-branch`, `unknown-window`: se
 *   nombra algo que no está en el layout.
 * - `duplicate-id`: ya hay un panel o un nodo con ese id.
 * - `invalid-command`: el comando está mal formado.
 * - `invalid-layout`: el layout que se intenta cargar no es válido.
 *
 * @typedef {'unknown-panel' | 'unknown-group' | 'unknown-branch' | 'unknown-window'
 *   | 'duplicate-id' | 'invalid-command' | 'invalid-layout'} LayoutErrorCode
 */

export class LayoutError extends Error {
  /**
   * @param {LayoutErrorCode} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'LayoutError';
    /** @type {LayoutErrorCode} */
    this.code = code;
  }
}

/**
 * Descripción serializable de un panel. El modelo solo usa `id`; el resto lo
 * interpreta quien pinta el panel.
 *
 * @typedef {Object} PanelState
 * @property {string} id Único entre los paneles del layout.
 * @property {string} [component] Nombre del renderer que pinta el contenido.
 * @property {string} [title]
 * @property {unknown} [params] Datos planos para el renderer. No se copian ni
 *   se congelan: para cambiarlos se usa el comando `updatePanel`.
 */

/**
 * Datos de un panel nuevo. Si no trae `id`, se genera uno.
 *
 * @typedef {Omit<PanelState, 'id'> & { id?: string }} NewPanel
 */

/**
 * Opciones de un grupo. La que falta toma el valor por defecto de quien pinta
 * el layout.
 *
 * @typedef {Object} GroupOptions
 * @property {string} [header] Cabecera del grupo: `tabs` para pestañas,
 *   `none` para no tener ninguna, o el nombre de una cabecera propia.
 * @property {number} [minimumWidth] Ancho mínimo del hueco del grupo, con su
 *   cabecera, en píxeles. Por defecto, el del dock.
 * @property {number} [maximumWidth] Ancho máximo. Por defecto no tiene. Si
 *   es igual que el mínimo, el grupo tiene un ancho fijo.
 * @property {number} [minimumHeight] Alto mínimo. Por defecto, el del dock.
 * @property {number} [maximumHeight] Alto máximo. Por defecto no tiene.
 */

/**
 * Hoja del árbol: paneles que comparten un mismo hueco, con uno a la vista.
 *
 * @typedef {Object} GroupNode
 * @property {'group'} type
 * @property {string} id Único entre los nodos del layout.
 * @property {readonly PanelState[]} panels Al menos uno.
 * @property {string} activePanelId Panel a la vista.
 * @property {string} [header] Cabecera del grupo. Ver `GroupOptions`.
 * @property {number} [minimumWidth] Límites de tamaño. Ver `GroupOptions`.
 * @property {number} [maximumWidth]
 * @property {number} [minimumHeight]
 * @property {number} [maximumHeight]
 */

/**
 * Rama del árbol: reparte su hueco entre sus hijos a lo largo de un eje.
 *
 * @typedef {Object} BranchNode
 * @property {'branch'} type
 * @property {string} id Único entre los nodos del layout.
 * @property {Orientation} orientation
 * @property {readonly LayoutNode[]} children Al menos dos.
 * @property {readonly number[]} sizes Peso de cada hijo. Solo importa la
 *   proporción entre hermanos; lo habitual es guardar los píxeles del último
 *   layout.
 */

/** @typedef {GroupNode | BranchNode} LayoutNode */

/**
 * Sitio y tamaño de una ventana, en píxeles, desde la esquina superior
 * izquierda de quien pinta el layout.
 *
 * @typedef {Object} WindowBounds
 * @property {number} x
 * @property {number} y
 * @property {number} width Mayor que cero.
 * @property {number} height Mayor que cero.
 */

/**
 * Ventana: un árbol aparte, que flota sobre el layout principal. Si se queda
 * sin grupos, desaparece.
 *
 * Las medidas son las que se pidieron. Quien pinta la ventana la ajusta a su
 * propio tamaño sin cambiarlas, igual que reparte los pesos de una rama.
 *
 * Con `popout`, la ventana pide una propia del navegador, fuera de la página.
 * El modelo solo lo apunta: abrirla es cosa de quien pinta el layout, que si
 * no puede la enseña flotando como las demás.
 *
 * @typedef {Object} LayoutWindow
 * @property {string} id Único entre los nodos del layout.
 * @property {LayoutNode} root
 * @property {number} x Ver `WindowBounds`.
 * @property {number} y
 * @property {number} width
 * @property {number} height
 * @property {true} [popout] Solo está en una ventana popout. Sus medidas son
 *   entonces de pantalla: `x` e `y`, la esquina de la ventana del navegador,
 *   y `width` y `height`, el tamaño de lo que se ve dentro de ella.
 */

/**
 * @typedef {Object} LayoutState
 * @property {LayoutNode | null} root Árbol principal. Es `null` si no tiene
 *   ningún panel.
 * @property {readonly LayoutWindow[]} windows Ventanas, de la que queda más
 *   abajo a la que queda más arriba. La del grupo con el foco es siempre la
 *   última.
 * @property {string | null} activeGroupId Grupo que tiene el foco. Solo es
 *   `null` si no hay ningún panel.
 * @property {string | null} maximizedGroupId Grupo maximizado: quien pinta
 *   el layout le da todo el sitio y oculta lo demás. Si no es `null`, es el
 *   grupo con el foco: cuando el foco pasa a otro, deja de estarlo.
 * @property {number} nextId Contador con el que se generan los ids.
 */

/**
 * @typedef {Object} PanelLocation
 * @property {PanelState} panel
 * @property {GroupNode} group Grupo que lo contiene.
 * @property {number} index Posición del panel dentro del grupo.
 */

/**
 * @typedef {Object} LayoutIndex
 * @property {Map<string, LayoutNode>} nodes Id de nodo → nodo.
 * @property {Map<string, BranchNode>} parents Id de nodo → rama que lo contiene.
 * @property {Map<string, GroupNode>} panelGroups Id de panel → su grupo.
 * @property {readonly GroupNode[]} groups Grupos en orden de lectura.
 */

/**
 * @typedef {Object} IdSource
 * @property {() => number} next Valor actual del contador.
 * @property {(prefix: 'g' | 'b' | 'w') => string} node Id para un grupo, una
 *   rama o una ventana.
 * @property {() => string} panel Id para un panel.
 */

const PANEL_KEYS = ['id', 'component', 'title', 'params'];

const LIMIT_KEYS = /** @type {const} */ (['minimumWidth', 'maximumWidth', 'minimumHeight', 'maximumHeight']);

/** Nombres de las medidas de una ventana. */
export const BOUNDS_KEYS = /** @type {const} */ (['x', 'y', 'width', 'height']);

/** @type {readonly LayoutWindow[]} */
const NO_WINDOWS = Object.freeze([]);

/** Nombres de las opciones de un grupo. */
export const GROUP_OPTION_KEYS = /** @type {const} */ (['header', ...LIMIT_KEYS]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Un peso válido para `sizes`: un número finito, cero o positivo.
 *
 * @param {unknown} value
 * @returns {value is number}
 */
export function isSize(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Valida la descripción de un panel y devuelve una copia inmutable.
 *
 * @param {unknown} data
 * @param {() => string} generateId Se llama si `data` no trae `id`.
 * @param {LayoutErrorCode} code Código del error si `data` no es válida.
 * @returns {PanelState}
 */
export function createPanel(data, generateId, code) {
  if (!isRecord(data)) {
    throw new LayoutError(code, 'Un panel tiene que ser un objeto');
  }
  for (const key of Object.keys(data)) {
    if (!PANEL_KEYS.includes(key)) {
      throw new LayoutError(code, `Un panel no admite la propiedad "${key}"`);
    }
  }

  const { id = generateId(), component, title, params } = data;
  if (typeof id !== 'string' || id === '') {
    throw new LayoutError(code, 'El id de un panel tiene que ser un texto no vacío');
  }
  if (component !== undefined && typeof component !== 'string') {
    throw new LayoutError(code, `El panel "${id}" tiene un \`component\` que no es un texto`);
  }
  if (title !== undefined && typeof title !== 'string') {
    throw new LayoutError(code, `El panel "${id}" tiene un \`title\` que no es un texto`);
  }

  /** @type {PanelState} */
  const panel = { id };
  if (component !== undefined) panel.component = component;
  if (title !== undefined) panel.title = title;
  if (params !== undefined) panel.params = params;
  return Object.freeze(panel);
}

/**
 * Valida las opciones de un grupo y devuelve solo las que vienen definidas.
 *
 * @param {Record<string, unknown>} data Objeto del que se leen las opciones.
 *   Sus demás propiedades se ignoran.
 * @param {LayoutErrorCode} code Código del error si alguna no es válida.
 * @returns {GroupOptions}
 */
export function readGroupOptions(data, code) {
  /** @type {GroupOptions} */
  const options = {};

  const { header } = data;
  if (header !== undefined) {
    if (typeof header !== 'string' || header === '') {
      throw new LayoutError(code, 'La cabecera de un grupo (`header`) tiene que ser un texto no vacío');
    }
    options.header = header;
  }

  for (const key of LIMIT_KEYS) {
    const value = data[key];
    if (value === undefined) continue;
    if (!isSize(value)) {
      throw new LayoutError(code, `El límite \`${key}\` de un grupo tiene que ser un número finito, cero o positivo`);
    }
    options[key] = value;
  }
  if (
    (options.minimumWidth ?? 0) > (options.maximumWidth ?? Infinity) ||
    (options.minimumHeight ?? 0) > (options.maximumHeight ?? Infinity)
  ) {
    throw new LayoutError(code, 'El tamaño mínimo de un grupo no puede superar a su máximo');
  }
  return options;
}

/**
 * @param {string} id
 * @param {readonly PanelState[]} panels Al menos uno.
 * @param {string} activePanelId Tiene que ser uno de `panels`.
 * @param {GroupOptions} [options] Ya validadas. Sirve otro grupo, para
 *   conservar las suyas.
 * @returns {GroupNode}
 */
export function createGroup(id, panels, activePanelId, options = {}) {
  /** @type {GroupNode} */
  const group = {
    type: 'group',
    id,
    panels: Object.isFrozen(panels) ? panels : Object.freeze([...panels]),
    activePanelId,
  };
  for (const key of GROUP_OPTION_KEYS) {
    const value = options[key];
    if (value !== undefined) /** @type {Record<string, unknown>} */ (group)[key] = value;
  }
  return Object.freeze(group);
}

/**
 * Crea una rama normalizada a partir de hijos que ya lo están.
 *
 * - Descarta los hijos `null`.
 * - Si un hijo es una rama con la misma orientación, lo sustituye por sus
 *   hijos, que se reparten el peso que tenía.
 * - Si queda un solo hijo, lo devuelve en lugar de la rama. Si no queda
 *   ninguno, devuelve `null`.
 *
 * @param {string} id
 * @param {Orientation} orientation
 * @param {readonly (LayoutNode | null)[]} children
 * @param {readonly number[]} sizes Un peso por cada elemento de `children`.
 * @returns {LayoutNode | null}
 */
export function createBranch(id, orientation, children, sizes) {
  /** @type {LayoutNode[]} */
  const nextChildren = [];
  /** @type {number[]} */
  const nextSizes = [];

  children.forEach((child, index) => {
    if (!child) return;

    if (child.type === 'branch' && child.orientation === orientation) {
      const total = child.sizes.reduce((sum, size) => sum + size, 0);
      child.children.forEach((grandchild, grandchildIndex) => {
        nextChildren.push(grandchild);
        nextSizes.push(
          total > 0
            ? (sizes[index] * child.sizes[grandchildIndex]) / total
            : sizes[index] / child.children.length,
        );
      });
      return;
    }

    nextChildren.push(child);
    nextSizes.push(sizes[index]);
  });

  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0];
  return Object.freeze({
    type: 'branch',
    id,
    orientation,
    children: Object.freeze(nextChildren),
    sizes: Object.freeze(nextSizes),
  });
}

/**
 * Medidas de una ventana a la que no se le dan: cada una sale un poco más
 * abajo y a la derecha que la anterior.
 *
 * @param {number} count Ventanas que ya hay.
 * @returns {WindowBounds}
 */
export function defaultBounds(count) {
  const offset = 32 + 24 * (count % 8);
  return { x: offset, y: offset, width: 400, height: 300 };
}

/**
 * Valida las medidas de una ventana.
 *
 * @param {unknown} data Objeto del que se leen. Sus demás propiedades se
 *   ignoran. Sin él valen las de `defaults`.
 * @param {WindowBounds} defaults Valor de las que no vienen. Sirve otra
 *   ventana, para conservar las suyas.
 * @param {LayoutErrorCode} code Código del error si alguna no es válida.
 * @returns {WindowBounds}
 */
export function readBounds(data, defaults, code) {
  if (data !== undefined && !isRecord(data)) {
    throw new LayoutError(code, 'Las medidas de una ventana tienen que ser un objeto');
  }

  const bounds = { x: defaults.x, y: defaults.y, width: defaults.width, height: defaults.height };
  for (const key of BOUNDS_KEYS) {
    const value = data?.[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new LayoutError(code, `La medida \`${key}\` de una ventana tiene que ser un número finito`);
    }
    bounds[key] = value;
  }
  if (bounds.width <= 0 || bounds.height <= 0) {
    throw new LayoutError(code, 'El ancho y el alto de una ventana tienen que ser mayores que cero');
  }
  return bounds;
}

/**
 * @param {string} id
 * @param {LayoutNode} root
 * @param {WindowBounds & { popout?: boolean }} source Medidas, ya validadas, y
 *   si es popout. Sirve otra ventana, para conservar lo suyo.
 * @returns {LayoutWindow}
 */
export function createWindow(id, root, source) {
  /** @type {LayoutWindow} */
  const created = { id, root, x: source.x, y: source.y, width: source.width, height: source.height };
  // Como las opciones de un grupo: lo que no se pide no está, y el JSON de una
  // ventana que flota es el de siempre.
  if (source.popout) created.popout = true;
  return Object.freeze(created);
}

/**
 * @param {LayoutNode | null} root
 * @param {string | null} activeGroupId Si no es un grupo del layout, se usa el
 *   primero.
 * @param {number} nextId
 * @param {readonly LayoutWindow[]} [windows] Si el grupo con el foco está en
 *   una, pasa a ser la última.
 * @param {string | null} [maximizedGroupId] Solo vale si es el grupo que
 *   queda con el foco.
 * @returns {LayoutState}
 */
export function createState(root, activeGroupId, nextId, windows = NO_WINDOWS, maximizedGroupId = null) {
  /** @param {LayoutNode} tree */
  const hasActive = (tree) => activeGroupId !== null && indexLayout(tree).nodes.get(activeGroupId)?.type === 'group';

  /** @type {string | null} */
  let active = null;
  /** Ventana del grupo con el foco, si está en una. @type {LayoutWindow | undefined} */
  let owner;
  if (root && hasActive(root)) {
    active = activeGroupId;
  } else {
    owner = windows.find((item) => hasActive(item.root));
    if (owner) {
      active = activeGroupId;
    } else if (root) {
      active = indexLayout(root).groups[0].id;
    } else if (windows.length > 0) {
      owner = windows[windows.length - 1];
      active = indexLayout(owner.root).groups[0].id;
    }
  }

  let ordered = windows;
  if (windows.length === 0) {
    ordered = NO_WINDOWS;
  } else if (owner && windows[windows.length - 1] !== owner) {
    ordered = Object.freeze([...windows.filter((item) => item !== owner), owner]);
  } else if (!Object.isFrozen(windows)) {
    ordered = Object.freeze([...windows]);
  }
  return Object.freeze({
    root,
    windows: ordered,
    activeGroupId: active,
    // Maximizar no sobrevive a un cambio de foco: lo que hay a la vista es
    // siempre el grupo con el que se está trabajando.
    maximizedGroupId: maximizedGroupId !== null && maximizedGroupId === active ? active : null,
    nextId,
  });
}

/** Layout sin paneles. */
export const EMPTY_LAYOUT = createState(null, null, 1);

/**
 * Genera ids que no están en uso. El contador solo avanza: el id de un nodo
 * que se quitó no se vuelve a dar.
 *
 * @param {number} start
 * @param {(id: string) => boolean} isNodeTaken
 * @param {(id: string) => boolean} isPanelTaken
 * @returns {IdSource}
 */
export function createIdSource(start, isNodeTaken, isPanelTaken) {
  let counter = start;

  /**
   * @param {string} prefix
   * @param {(id: string) => boolean} isTaken
   */
  const generate = (prefix, isTaken) => {
    let id;
    do {
      id = `${prefix}${counter++}`;
    } while (isTaken(id));
    return id;
  };

  return {
    next: () => counter,
    node: (prefix) => generate(prefix, isNodeTaken),
    panel: () => generate('p', isPanelTaken),
  };
}

/** @type {WeakMap<LayoutNode, LayoutIndex>} */
const indexes = new WeakMap();

/**
 * @param {LayoutNode} node
 * @param {LayoutIndex & { groups: GroupNode[] }} index
 */
function addToIndex(node, index) {
  index.nodes.set(node.id, node);

  if (node.type === 'group') {
    index.groups.push(node);
    for (const panel of node.panels) index.panelGroups.set(panel.id, node);
    return;
  }

  for (const child of node.children) {
    index.parents.set(child.id, node);
    addToIndex(child, index);
  }
}

/**
 * Índice de un árbol para buscar por id. Se calcula una sola vez por árbol:
 * como los nodos son inmutables, no caduca.
 *
 * @param {LayoutNode} root
 * @returns {LayoutIndex}
 */
export function indexLayout(root) {
  let index = indexes.get(root);
  if (!index) {
    /** @type {GroupNode[]} */
    const groups = [];
    const building = { nodes: new Map(), parents: new Map(), panelGroups: new Map(), groups };
    addToIndex(root, building);
    Object.freeze(groups);
    index = building;
    indexes.set(root, index);
  }
  return index;
}

/**
 * Busca en el árbol principal y después en el de cada ventana.
 *
 * @template T
 * @param {LayoutState} state
 * @param {(index: LayoutIndex) => T | undefined} pick
 * @returns {T | undefined}
 */
function search(state, pick) {
  let found = state.root ? pick(indexLayout(state.root)) : undefined;
  for (let at = 0; found === undefined && at < state.windows.length; at += 1) {
    found = pick(indexLayout(state.windows[at].root));
  }
  return found;
}

/**
 * Grupo o rama con ese id, esté en el árbol principal o en una ventana.
 *
 * @param {LayoutState} state
 * @param {string} id
 * @returns {LayoutNode | undefined}
 */
export function findNode(state, id) {
  return search(state, (index) => index.nodes.get(id));
}

/**
 * @param {LayoutState} state
 * @param {string} groupId
 * @returns {GroupNode | undefined}
 */
export function findGroup(state, groupId) {
  const node = findNode(state, groupId);
  return node?.type === 'group' ? node : undefined;
}

/**
 * @param {LayoutState} state
 * @param {string} branchId
 * @returns {BranchNode | undefined}
 */
export function findBranch(state, branchId) {
  const node = findNode(state, branchId);
  return node?.type === 'branch' ? node : undefined;
}

/**
 * @param {LayoutState} state
 * @param {string} windowId
 * @returns {LayoutWindow | undefined}
 */
export function findWindow(state, windowId) {
  return state.windows.find((item) => item.id === windowId);
}

/**
 * Ventana en la que está un grupo o una rama.
 *
 * @param {LayoutState} state
 * @param {string} nodeId
 * @returns {LayoutWindow | undefined} `undefined` si está en el árbol
 *   principal o no está en el layout.
 */
export function getWindowOf(state, nodeId) {
  return state.windows.find((item) => indexLayout(item.root).nodes.has(nodeId));
}

/**
 * Busca un panel y dice en qué grupo y en qué posición está.
 *
 * @param {LayoutState} state
 * @param {string} panelId
 * @returns {PanelLocation | undefined}
 */
export function findPanel(state, panelId) {
  const group = search(state, (index) => index.panelGroups.get(panelId));
  if (!group) return undefined;

  const index = group.panels.findIndex((panel) => panel.id === panelId);
  return { panel: group.panels[index], group, index };
}

/** @type {readonly GroupNode[]} */
const NO_GROUPS = Object.freeze([]);

/** @type {WeakMap<LayoutState, readonly GroupNode[]>} */
const groupLists = new WeakMap();

/**
 * Grupos del layout: los del árbol principal en orden de lectura, de
 * izquierda a derecha y de arriba abajo, y después los de cada ventana.
 *
 * @param {LayoutState} state
 * @returns {readonly GroupNode[]}
 */
export function getGroups(state) {
  const main = state.root ? indexLayout(state.root).groups : NO_GROUPS;
  if (state.windows.length === 0) return main;

  let groups = groupLists.get(state);
  if (!groups) {
    groups = Object.freeze([...main, ...state.windows.flatMap((item) => indexLayout(item.root).groups)]);
    groupLists.set(state, groups);
  }
  return groups;
}

/**
 * Todos los paneles del layout, en el orden de sus grupos.
 *
 * @param {LayoutState} state
 * @returns {PanelState[]}
 */
export function getPanels(state) {
  return getGroups(state).flatMap((group) => group.panels);
}

/**
 * Grupo que tiene el foco. Solo falta en un layout vacío.
 *
 * @param {LayoutState} state
 * @returns {GroupNode | undefined}
 */
export function getActiveGroup(state) {
  return state.activeGroupId === null ? undefined : findGroup(state, state.activeGroupId);
}

/**
 * Grupo maximizado, si lo hay.
 *
 * @param {LayoutState} state
 * @returns {GroupNode | undefined}
 */
export function getMaximizedGroup(state) {
  return state.maximizedGroupId === null ? undefined : findGroup(state, state.maximizedGroupId);
}

/**
 * Panel activo: el que está a la vista en el grupo que tiene el foco.
 *
 * @param {LayoutState} state
 * @returns {PanelState | undefined}
 */
export function getActivePanel(state) {
  const group = getActiveGroup(state);
  return group?.panels.find((panel) => panel.id === group.activePanelId);
}

/**
 * Paneles que aparecen y que desaparecen al pasar de un estado a otro. Un
 * panel es el mismo mientras conserva su id, cambie o no de grupo.
 *
 * @param {LayoutState} previous
 * @param {LayoutState} state
 * @returns {{ added: PanelState[], removed: PanelState[] }}
 */
export function diffPanels(previous, state) {
  // Lo habitual: los árboles son los mismos y solo ha cambiado el foco.
  if (previous.root === state.root && previous.windows === state.windows) return { added: [], removed: [] };

  const panelsBefore = getPanels(previous);
  const panelsAfter = getPanels(state);
  const before = new Set(panelsBefore.map((panel) => panel.id));
  const after = new Set(panelsAfter.map((panel) => panel.id));
  return {
    added: panelsAfter.filter((panel) => !before.has(panel.id)),
    removed: panelsBefore.filter((panel) => !after.has(panel.id)),
  };
}
