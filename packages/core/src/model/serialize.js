/**
 * Paso del layout a JSON y vuelta.
 *
 * El estado ya es un árbol de datos planos, así que guardarlo es añadirle la
 * versión del formato. Lo delicado es cargarlo: lo que llega puede venir de
 * un archivo antiguo o estar escrito a mano, y se valida entero antes de
 * usarlo.
 */

import {
  LayoutError,
  createBranch,
  createGroup,
  createIdSource,
  createPanel,
  createState,
  createWindow,
  defaultBounds,
  isRecord,
  isSize,
  readBounds,
  readGroupOptions,
} from './layout.js';

/** @typedef {import('./layout.js').IdSource} IdSource */
/** @typedef {import('./layout.js').LayoutNode} LayoutNode */
/** @typedef {import('./layout.js').LayoutState} LayoutState */
/** @typedef {import('./layout.js').LayoutWindow} LayoutWindow */
/** @typedef {import('./layout.js').NewPanel} NewPanel */
/** @typedef {import('./layout.js').Orientation} Orientation */

/** Versión del formato de `SerializedLayout`. */
export const LAYOUT_VERSION = 1;

/**
 * Layout tal como lo devuelve `serializeLayout`. Se puede pasar a
 * `JSON.stringify` siempre que los `params` de los paneles sean datos planos.
 *
 * @typedef {Object} SerializedLayout
 * @property {1} version Versión del formato.
 * @property {LayoutNode | null} root
 * @property {readonly LayoutWindow[]} [windows] Solo si hay alguna ventana.
 * @property {string | null} activeGroupId
 * @property {string} [maximizedGroupId] Solo si hay un grupo maximizado.
 * @property {number} nextId
 */

/**
 * Grupo de un layout escrito a mano.
 *
 * @typedef {Object} GroupInput
 * @property {'group'} type
 * @property {string} [id] Si falta, se genera.
 * @property {readonly NewPanel[]} panels Un grupo sin paneles se descarta.
 * @property {string} [activePanelId] Por defecto, el primer panel.
 * @property {string} [header] Cabecera del grupo: `tabs`, `none` o el nombre
 *   de una cabecera propia. Por defecto, la del dock.
 * @property {number} [minimumWidth] Límites de tamaño del grupo, en píxeles.
 *   Por defecto, los del dock.
 * @property {number} [maximumWidth]
 * @property {number} [minimumHeight]
 * @property {number} [maximumHeight]
 */

/**
 * Rama de un layout escrito a mano. No hace falta que esté normalizada.
 *
 * @typedef {Object} BranchInput
 * @property {'branch'} type
 * @property {string} [id] Si falta, se genera.
 * @property {Orientation} orientation
 * @property {readonly (GroupInput | BranchInput)[]} children
 * @property {readonly number[]} [sizes] Un peso por hijo. Por defecto, todos
 *   iguales.
 */

/**
 * Ventana de un layout escrito a mano.
 *
 * @typedef {Object} WindowInput
 * @property {string} [id] Si falta, se genera.
 * @property {GroupInput | BranchInput | null} root Una ventana sin paneles
 *   se descarta.
 * @property {number} [x] Sitio y tamaño, en píxeles. Lo que falte se elige
 *   solo.
 * @property {number} [y]
 * @property {number} [width]
 * @property {number} [height]
 * @property {boolean} [popout] Con `true`, la ventana es popout y sus medidas
 *   son de pantalla.
 */

/**
 * Lo que acepta `deserializeLayout`: lo que devuelve `serializeLayout` o un
 * layout escrito a mano, en el que se puede omitir lo que el modelo sabe
 * deducir.
 *
 * @typedef {Object} LayoutInput
 * @property {1} version
 * @property {GroupInput | BranchInput | null} [root] Sin él, el layout
 *   principal está vacío.
 * @property {readonly WindowInput[]} [windows] Ventanas, de la de más abajo
 *   a la de más arriba: flotan sobre el layout o, con `popout`, piden una
 *   propia del navegador.
 * @property {string | null} [activeGroupId] Por defecto, el primer grupo.
 * @property {string | null} [maximizedGroupId] Grupo maximizado, que además
 *   recibe el foco. Si no existe, no hay ninguno.
 * @property {number} [nextId]
 */

/**
 * @typedef {Object} IdSets
 * @property {Set<string>} nodes
 * @property {Set<string>} panels
 */

/** @param {string} message */
const invalid = (message) => new LayoutError('invalid-layout', message);

/**
 * Convierte el estado en un objeto listo para guardar.
 *
 * @param {LayoutState} state
 * @returns {SerializedLayout}
 */
export function serializeLayout(state) {
  return {
    version: LAYOUT_VERSION,
    root: state.root,
    // Sin ventanas, el JSON es el mismo que antes de que existieran.
    ...(state.windows.length > 0 ? { windows: state.windows } : null),
    activeGroupId: state.activeGroupId,
    ...(state.maximizedGroupId !== null ? { maximizedGroupId: state.maximizedGroupId } : null),
    nextId: state.nextId,
  };
}

/**
 * Recoge los ids que vienen escritos en el árbol, sin validar nada más.
 *
 * @param {unknown} node
 * @param {IdSets} taken
 */
function collectIds(node, taken) {
  if (!isRecord(node)) return;
  if (typeof node.id === 'string') taken.nodes.add(node.id);

  for (const panel of Array.isArray(node.panels) ? node.panels : []) {
    if (isRecord(panel) && typeof panel.id === 'string') taken.panels.add(panel.id);
  }
  for (const child of Array.isArray(node.children) ? node.children : []) {
    collectIds(child, taken);
  }
}

/**
 * @param {unknown} data
 * @param {IdSource} ids
 * @param {IdSets} seen Ids ya leídos, para detectar los repetidos.
 * @returns {LayoutNode | null} `null` si el nodo se queda sin contenido.
 */
function readNode(data, ids, seen) {
  if (!isRecord(data)) throw invalid('Un nodo del layout tiene que ser un objeto');

  const { type } = data;
  if (type !== 'group' && type !== 'branch') throw invalid(`Tipo de nodo desconocido: "${type}"`);

  const id = data.id === undefined ? ids.node(type === 'group' ? 'g' : 'b') : data.id;
  if (typeof id !== 'string' || id === '') throw invalid('El id de un nodo tiene que ser un texto no vacío');
  if (seen.nodes.has(id)) throw new LayoutError('duplicate-id', `Hay dos nodos con el id "${id}"`);
  seen.nodes.add(id);

  if (type === 'group') {
    if (!Array.isArray(data.panels)) throw invalid(`El grupo "${id}" no tiene una lista de paneles`);

    const panels = data.panels.map((item) => {
      const panel = createPanel(item, ids.panel, 'invalid-layout');
      if (seen.panels.has(panel.id)) {
        throw new LayoutError('duplicate-id', `Hay dos paneles con el id "${panel.id}"`);
      }
      seen.panels.add(panel.id);
      return panel;
    });
    if (panels.length === 0) return null;

    const active = panels.find((panel) => panel.id === data.activePanelId) ?? panels[0];
    return createGroup(id, panels, active.id, readGroupOptions(data, 'invalid-layout'));
  }

  const { orientation, children } = data;
  if (orientation !== 'horizontal' && orientation !== 'vertical') {
    throw invalid(`La rama "${id}" tiene una orientación desconocida: "${orientation}"`);
  }
  if (!Array.isArray(children)) throw invalid(`La rama "${id}" no tiene una lista de hijos`);

  const sizes = data.sizes === undefined ? children.map(() => 1) : data.sizes;
  if (!Array.isArray(sizes) || sizes.length !== children.length || !sizes.every(isSize)) {
    throw invalid(`La rama "${id}" necesita un peso por hijo, finito y no negativo`);
  }

  return createBranch(
    id,
    orientation,
    children.map((child) => readNode(child, ids, seen)),
    sizes,
  );
}

/**
 * Valida un layout guardado o escrito a mano y devuelve su estado.
 *
 * Es estricto con la estructura: lanza `LayoutError` si falta algo que no se
 * puede deducir o si hay ids repetidos. Lo que sí se puede deducir se
 * corrige: genera los ids que faltan, normaliza los árboles, descarta los
 * grupos y las ventanas vacíos y, si el panel a la vista o el grupo con el
 * foco no existen, usa el primero. Un grupo maximizado que no existe se
 * ignora.
 *
 * @param {unknown} data
 * @returns {LayoutState}
 */
export function deserializeLayout(data) {
  if (!isRecord(data)) throw invalid('Un layout tiene que ser un objeto');
  if (data.version !== LAYOUT_VERSION) {
    throw invalid(`Versión de layout no compatible: ${data.version}. Se esperaba la ${LAYOUT_VERSION}`);
  }

  // Los ids que vienen escritos se recogen antes, para que ninguno de los que
  // se generen coincida con ellos.
  /** @type {IdSets} */
  const taken = { nodes: new Set(), panels: new Set() };
  collectIds(data.root, taken);

  const { nextId, activeGroupId, maximizedGroupId } = data;
  const windowsData = data.windows === undefined ? [] : data.windows;
  if (!Array.isArray(windowsData)) throw invalid('`windows` tiene que ser una lista');
  for (const item of windowsData) {
    if (!isRecord(item)) throw invalid('Una ventana tiene que ser un objeto');
    if (typeof item.id === 'string') taken.nodes.add(item.id);
    collectIds(item.root, taken);
  }

  const ids = createIdSource(
    typeof nextId === 'number' && Number.isInteger(nextId) && nextId > 0 ? nextId : 1,
    (id) => taken.nodes.has(id),
    (id) => taken.panels.has(id),
  );

  /** @type {IdSets} */
  const seen = { nodes: new Set(), panels: new Set() };
  const root = data.root === undefined || data.root === null ? null : readNode(data.root, ids, seen);

  /** @type {LayoutWindow[]} */
  const windows = [];
  for (const item of windowsData) {
    const id = item.id === undefined ? ids.node('w') : item.id;
    if (typeof id !== 'string' || id === '') throw invalid('El id de una ventana tiene que ser un texto no vacío');
    if (seen.nodes.has(id)) throw new LayoutError('duplicate-id', `Hay dos nodos con el id "${id}"`);
    seen.nodes.add(id);

    const tree = item.root === undefined || item.root === null ? null : readNode(item.root, ids, seen);
    const bounds = readBounds(item, defaultBounds(windows.length), 'invalid-layout');
    const { popout } = item;
    if (popout !== undefined && typeof popout !== 'boolean') {
      throw invalid(`La ventana "${id}" tiene un \`popout\` que no es \`true\` ni \`false\``);
    }
    if (tree) windows.push(createWindow(id, tree, { ...bounds, popout: popout === true }));
  }

  const next = ids.next();
  // El grupo maximizado es el que tiene el foco, diga lo que diga
  // `activeGroupId`.
  if (typeof maximizedGroupId === 'string') {
    const state = createState(root, maximizedGroupId, next, windows, maximizedGroupId);
    if (state.maximizedGroupId !== null) return state;
  }
  return createState(root, typeof activeGroupId === 'string' ? activeGroupId : null, next, windows);
}
