import { MessageBus } from '../bus/message-bus.js';
import { DragController } from '../dnd/drag-controller.js';
import { Grid } from '../grid/grid.js';
import { Decorations } from '../lifecycle/decorations.js';
import { DisposableStore, toDisposable } from '../lifecycle/disposable.js';
import { Emitter } from '../lifecycle/emitter.js';
import { rethrowLater, safely } from '../lifecycle/safely.js';
import { LayoutModel } from '../model/layout-model.js';
import {
  diffPanels,
  findGroup,
  findPanel,
  findWindow,
  getActiveGroup,
  getActivePanel,
  getGroups,
  getMaximizedGroup,
  getPanels,
  getWindowOf,
} from '../model/layout.js';
import { GroupView, lookup } from './group-view.js';
import { PanelLayer } from './panel-layer.js';
import { WindowLayer } from './window-layer.js';

/** @typedef {import('../dnd/drag-controller.js').DragSource} DragSource */
/** @typedef {import('../dnd/drag-controller.js').DropCandidate} DropCandidate */
/** @typedef {import('../dnd/drag-controller.js').DropResolver} DropResolver */
/** @typedef {import('../grid/geometry.js').Rect} Rect */
/** @typedef {import('../grid/grid.js').GridGroupView} GridGroupView */
/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('../model/commands.js').GroupChanges} GroupChanges */
/** @typedef {import('../model/commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('../model/commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('../model/commands.js').PanelChanges} PanelChanges */
/** @typedef {import('../model/commands.js').WindowChanges} WindowChanges */
/** @typedef {import('../model/layout-model.js').LayoutChange} LayoutChange */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').LayoutWindow} LayoutWindow */
/** @typedef {import('../model/layout.js').NewPanel} NewPanel */
/** @typedef {import('../model/layout.js').PanelLocation} PanelLocation */
/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('../model/serialize.js').SerializedLayout} SerializedLayout */
/** @typedef {import('./group-view.js').HeaderDecorator} HeaderDecorator */
/** @typedef {import('./group-view.js').HeaderFactory} HeaderFactory */
/** @typedef {import('./group-view.js').Insets} Insets */
/**
 * @template T
 * @typedef {import('./group-view.js').Registry<T>} Registry
 */
/** @typedef {import('./panel-layer.js').PanelFactory} PanelFactory */
/** @typedef {import('./panel-layer.js').PanelRenderer} PanelRenderer */
/** @typedef {import('./panel-layer.js').Slot} Slot */
/** @typedef {import('./window-layer.js').Size} Size */
/** @typedef {import('./window-layer.js').WindowDecorator} WindowDecorator */
/**
 * @template T
 * @typedef {import('../lifecycle/emitter.js').Subscribe<T>} Subscribe
 */

/**
 * Textos que el dock pone en su interfaz.
 *
 * @typedef {Object} DockLabels
 * @property {string} close Botón que cierra un panel. Por defecto, `Cerrar`.
 * @property {string} resize Nombre, para un lector de pantalla, de la línea
 *   que separa dos grupos y les cambia el tamaño. Por defecto,
 *   `Cambiar tamaño`.
 * @property {string} tabs Nombre de la lista con todas las pestañas de un
 *   grupo, que aparece cuando no caben en su cabecera. Por defecto,
 *   `Pestañas`.
 * @property {string} window Nombre, para un lector de pantalla, de cada
 *   ventana que flota sobre el layout. Por defecto, `Ventana`.
 */

/**
 * Ventana que se pinta fuera del dock, en el sitio que le ha dado un plugin.
 *
 * @typedef {Object} HostedWindow
 * @property {HTMLElement} element Raíz en la que se pinta, hija de ese sitio:
 *   lleva las clases de la raíz del dock y, además, `dock-popout`.
 * @property {(width: number, height: number) => void} layout Ajusta la
 *   ventana a ese tamaño. Solo hace falta donde no hay `ResizeObserver`:
 *   donde lo hay, sigue por su cuenta el tamaño de su raíz.
 * @property {() => void} dispose Quita la raíz y devuelve la ventana al dock,
 *   con el contenido de sus paneles. Llamarlo más de una vez no tiene efecto.
 */

/**
 * Lo que recibe un plugin: el dock y los puntos por los que se amplía.
 *
 * @typedef {Object} PluginContext
 * @property {Dock} dock
 * @property {Size} size Tamaño del dock, en píxeles. Es cero mientras no lo
 *   tiene.
 * @property {(decorator: WindowDecorator) => Disposable} decorateWindows
 *   Añade algo al marco de cada ventana, a las que hay y a las que vengan:
 *   por ejemplo, las asas para cambiarle el tamaño.
 * @property {(decorator: HeaderDecorator) => Disposable} decorateHeaders
 *   Añade algo a la zona de acciones de la cabecera de cada grupo, a las que
 *   hay y a las que vengan: por ejemplo, un botón que lo maximiza. Un grupo
 *   sin cabecera no tiene dónde ponerlo.
 * @property {(decorator: (root: HTMLElement) => Disposable | void) => Disposable} decorateRoots
 *   Añade algo a cada raíz en la que pinta el dock: la suya (`dock.element`)
 *   y la de cada ventana que se pinta fuera con `hostWindow`, las que hay y
 *   las que vengan. Es donde un plugin pone los listeners de los gestos que
 *   valen en todas: los eventos de otro documento no llegan a `dock.element`.
 * @property {(windowId: string, container: HTMLElement) => HostedWindow} hostWindow
 *   Pinta una ventana del layout dentro de `container`, que puede ser de otro
 *   documento, en lugar de flotando sobre el dock: es lo que hace una ventana
 *   popout. La ventana ocupa `container` entero y el contenido de sus paneles
 *   pasa a él; un grupo maximizado ocupa el sitio en el que se pinta, sin
 *   ocultar lo que hay en los demás. Vale aunque la ventana aún no exista.
 * @property {(resolver: DropResolver, options?: { outside?: boolean }) => Disposable} addDropResolver
 *   Decide dónde cae lo que se arrastra antes que el dock: por ejemplo, en
 *   una ventana nueva si Mayús está pulsada. Se le pregunta mientras el
 *   puntero está sobre el dock o sobre una ventana que se pinta fuera de él.
 *   Con `outside: true`, solo cuando está fuera de todo, que es donde el dock
 *   no deja soltar: por ejemplo, para sacar lo que se arrastra a una ventana
 *   popout.
 * @property {(source: DragSource, target?: LayoutTarget) => LayoutCommand | undefined} resolveDrop
 *   Comando con el que algo iría a ese destino, como si se arrastrara hasta
 *   allí y se soltara: en el centro de un grupo que intercambia en lugar de
 *   apilar es un intercambio, y la última palabra la tiene `canDrop`.
 *   `undefined` si no se puede, o si `dragAndDrop` es `false`. Es con lo
 *   que se mueve algo con otro gesto, como el teclado, sin saltarse lo que
 *   el dock permite.
 * @property {(groupId: string) => Rect | undefined} rectOf Hueco de un grupo
 *   que está a la vista, en píxeles desde la esquina del dock o, si su
 *   ventana se pinta fuera, desde la de la raíz de esa ventana. `undefined`
 *   si no lo está, porque lo tapa el grupo maximizado, o si aún no hay
 *   tamaño.
 * @property {(error: unknown) => void} onError Donde el dock entrega los
 *   errores del código que no es suyo.
 */

/**
 * Un plugin amplía el dock con algo que el core no trae: recibe el dock y, si
 * devuelve algo, se libera cuando el dock se desmonta.
 *
 * @typedef {(context: PluginContext) => Disposable | void} DockPlugin
 */

/**
 * @typedef {Object} DockOptions
 * @property {string} [className] Clases CSS adicionales para el elemento raíz.
 * @property {LayoutInput} [layout] Layout inicial, guardado o escrito a mano.
 *   Sin él, el dock empieza vacío.
 * @property {Registry<PanelFactory>} [components] Renderers de los paneles,
 *   por el nombre que cada panel lleva en `component`: un objeto o una
 *   función que recibe el nombre. Se consulta al crear el contenido de cada
 *   panel, la primera vez que se ve.
 * @property {string} [header] Cabecera de los grupos que no piden otra:
 *   `tabs` (por defecto), `none` o el nombre de una de `headers`.
 * @property {Registry<HeaderFactory>} [headers] Cabeceras propias, por
 *   nombre: un objeto o una función que recibe el nombre. Un grupo la elige
 *   con su opción `header`. Se consulta cada vez que el grupo cambia.
 * @property {boolean} [locked] Si es `true`, los sashes no se pueden
 *   arrastrar.
 * @property {boolean} [dragAndDrop] Con `false`, los paneles y los grupos no
 *   se pueden arrastrar. Por defecto, `true`.
 * @property {(candidate: DropCandidate) => boolean} [canDrop] Decide dónde se
 *   puede soltar lo que se arrastra. Recibe lo que se arrastra y el comando
 *   que se despacharía; si no devuelve `true`, ese destino ni se enseña ni
 *   admite soltar. Se consulta cuando cambia el destino, no con cada
 *   movimiento del puntero. Sin ella se puede soltar en cualquier sitio.
 * @property {number} [minimumGroupWidth] Ancho mínimo de un grupo, en
 *   píxeles. Por defecto, 100.
 * @property {number} [minimumGroupHeight] Alto mínimo de un grupo. Por
 *   defecto, 80.
 * @property {Partial<DockLabels>} [labels]
 * @property {readonly DockPlugin[]} [plugins] Plugins que se instalan al
 *   crear el dock, en este orden. Es lo mismo que llamar a `use` con cada
 *   uno.
 * @property {(error: unknown) => void} [onError] Recibe los errores que
 *   lanzan los renderers, las cabeceras propias, los plugins y los listeners
 *   de los eventos. Por defecto se relanzan fuera del pintado, como errores no
 *   capturados.
 */

/**
 * @typedef {Object} PanelEvent
 * @property {PanelState} panel
 */

/**
 * @typedef {Object} ActivePanelEvent
 * @property {PanelState | undefined} panel Panel que pasa a ser el activo.
 *   Falta si el dock se ha quedado vacío.
 * @property {PanelState | undefined} previous El que lo era hasta ahora, siga
 *   o no en el dock.
 */

/**
 * @typedef {Object} GroupEvent
 * @property {GroupNode} group
 */

/**
 * @typedef {Object} DragStartEvent
 * @property {DragSource} source Lo que se arrastra: un panel, un grupo o un
 *   panel nuevo.
 */

/**
 * @typedef {Object} DragEndEvent
 * @property {DragSource} source Lo que se arrastraba.
 * @property {LayoutCommand | undefined} command Comando con el que se ha
 *   soltado, ya aplicado. Falta si el arrastre se ha cancelado o se ha
 *   soltado donde no se puede.
 */

/**
 * @typedef {Object} ActiveGroupEvent
 * @property {GroupNode | undefined} group Grupo que recibe el foco. Falta si
 *   el dock se ha quedado vacío.
 * @property {GroupNode | undefined} previous El que lo tenía hasta ahora, tal
 *   como estaba, siga o no en el dock.
 */

/**
 * Dónde va un panel nuevo: un destino como el de los demás comandos (un
 * grupo, un lado o, con `position: 'window'`, una ventana que flota sobre el
 * layout) y, con `activate: false`, sin ponerlo a la vista ni darle el foco
 * a su grupo. Si estrena grupo, `group` le da sus opciones y, a un lado,
 * `size` dice qué parte del destino se queda: una cámara más en un mosaico
 * sin cabeceras es `{ position: 'right', group: { header: 'none' } }`.
 *
 * @typedef {LayoutTarget & { activate?: boolean }} AddPanelOptions
 */

/**
 * Los métodos que cambian el layout despachan cada uno un comando del
 * modelo. Lanzan `LayoutError` si no se puede aplicar, por ejemplo porque el
 * panel no existe; en ese caso no cambia nada.
 *
 * @typedef {Object} Dock
 * @property {HTMLElement} element Elemento raíz, hijo de `container`.
 * @property {MessageBus} bus Canal de comunicación entre los paneles de este
 *   dock. Se destruye con él.
 * @property {LayoutModel} model Modelo del layout, por debajo de los métodos
 *   del dock: el estado inmutable (`model.state`), los comandos como datos
 *   (`model.dispatch`) y sus cambios (`model.onDidChange`).
 * @property {(panel: NewPanel, options?: AddPanelOptions) => PanelState} addPanel
 *   Añade un panel y lo devuelve tal como queda en el layout, con el id que
 *   se le haya generado si no traía uno. Sin opciones va al grupo activo.
 * @property {(panelId: string) => void} removePanel Quita un panel. Si era
 *   el único de su grupo, el grupo desaparece.
 * @property {(panelId: string, target?: LayoutTarget) => void} movePanel
 *   Mueve un panel a otro grupo, a otra posición entre las pestañas del suyo,
 *   a un hueco nuevo o, con `position: 'window'`, a una ventana: flota sobre
 *   el layout o, con `popout: true`, es una del navegador, si está el plugin
 *   que las abre. Queda a la vista y con el foco.
 * @property {(panelId: string, withPanelId: string) => void} swapPanels
 *   Intercambia dos paneles: cada uno ocupa el sitio del otro.
 * @property {(panelId: string, changes: PanelChanges) => void} updatePanel
 *   Cambia propiedades de un panel, como el título o los parámetros. Una
 *   propiedad con valor `undefined` se quita.
 * @property {(panelId: string) => void} setActivePanel Pone un panel a la
 *   vista y le da el foco a su grupo.
 * @property {(groupId: string, target?: LayoutTarget) => void} moveGroup
 *   Mueve un grupo con todos sus paneles.
 * @property {(groupId: string, withGroupId: string) => void} swapGroups
 *   Intercambia dos grupos de sitio, cada uno con todos sus paneles.
 * @property {(groupId: string, changes: GroupChanges) => void} updateGroup
 *   Cambia opciones de un grupo: su cabecera o sus límites de tamaño. Una
 *   opción con valor `undefined` vuelve a su valor por defecto.
 * @property {(groupId: string) => void} removeGroup Quita un grupo con todos
 *   sus paneles.
 * @property {(groupId: string) => void} setActiveGroup Le da el foco a un
 *   grupo. Si está en una ventana, la pone encima de las demás.
 * @property {(groupId: string) => void} maximizeGroup Maximiza un grupo: le
 *   da el foco y lo deja como el único a la vista, con todo el dock o, si
 *   está en una ventana popout, con toda ella. El layout no cambia. Deja de
 *   estar maximizado con `restoreGroup`, cuando el foco pasa a otro grupo y
 *   cuando el grupo se mueve.
 * @property {() => void} restoreGroup Devuelve a su sitio el grupo maximizado.
 *   Si no hay ninguno, no hace nada.
 * @property {(windowId: string, changes: WindowChanges) => void} updateWindow
 *   Mueve una ventana, le cambia el tamaño o, con `popout`, la pasa de
 *   flotar sobre el layout a ser una del navegador, y al revés.
 * @property {(windowId: string) => void} removeWindow Quita una ventana con
 *   todos sus grupos.
 * @property {(panelId: string) => PanelLocation | undefined} findPanel Busca
 *   un panel y dice en qué grupo y en qué posición está.
 * @property {(groupId: string) => GroupNode | undefined} findGroup
 * @property {(windowId: string) => LayoutWindow | undefined} findWindow
 * @property {(groupId: string) => LayoutWindow | undefined} windowOf Ventana
 *   en la que está un grupo. `undefined` si está en el layout principal o no
 *   está en el dock.
 * @property {(panelId: string) => string} contentId Id que lleva en el DOM
 *   el elemento que envuelve el contenido de un panel, exista ya o no. Es lo
 *   que una cabecera propia pone en el `aria-controls` de su pestaña.
 * @property {readonly PanelState[]} panels Todos los paneles, en el orden de
 *   sus grupos.
 * @property {readonly GroupNode[]} groups Los grupos del layout principal, de
 *   izquierda a derecha y de arriba abajo, y después los de las ventanas.
 * @property {readonly LayoutWindow[]} windows Las ventanas del layout, de la
 *   de más abajo a la de más arriba: las que flotan sobre él y las popout.
 * @property {PanelState | undefined} activePanel Panel a la vista en el
 *   grupo con el foco. Solo falta si el dock está vacío.
 * @property {GroupNode | undefined} activeGroup Grupo con el foco.
 * @property {GroupNode | undefined} maximizedGroup Grupo maximizado, si hay
 *   alguno. Mientras lo haya, la raíz en la que se pinta lleva la clase
 *   `dock-maximized`: la del dock o la de su ventana popout.
 * @property {Size} minimumSize Tamaño por debajo del cual el layout principal
 *   ya no cabe y se recorta: sale de los mínimos de sus grupos y de cómo los
 *   reparte el árbol. Es lo que hay que darle al `min-width` y al
 *   `min-height` del contenedor. Las ventanas no cuentan: se ajustan solas al
 *   dock.
 * @property {() => SerializedLayout} toJSON Layout listo para guardar.
 *   `JSON.stringify(dock)` usa este método.
 * @property {(layout: LayoutInput) => void} fromJSON Sustituye el layout
 *   entero por uno guardado o escrito a mano. Los paneles que siguen, por
 *   su id, conservan su contenido.
 * @property {Readonly<DockLabels>} labels
 * @property {boolean} locked Si es `true`, los sashes no se pueden arrastrar.
 * @property {number} minimumGroupWidth Ancho mínimo de los grupos que no
 *   tienen el suyo, en píxeles. Al cambiarlo, el layout se reparte de nuevo.
 * @property {number} minimumGroupHeight Su alto mínimo.
 * @property {boolean} dragAndDrop Con `false`, los paneles y los grupos no
 *   se pueden arrastrar, y el arrastre que haya en curso se cancela.
 * @property {(event: PointerEvent, source: DragSource) => boolean} startDrag
 *   Empieza a arrastrar un panel, un grupo o un panel nuevo desde el
 *   `pointerdown` de cualquier elemento, esté o no dentro del dock. Las
 *   cabeceras ya lo hacen solas; sirve para que el contenido de un panel, o
 *   una lista de fuera, tenga su propia asa. El arrastre empieza cuando el
 *   puntero se aleja unos píxeles: hasta entonces sigue siendo una pulsación.
 *   Devuelve `false` si no hay nada que arrastrar.
 * @property {Subscribe<PanelEvent>} onDidAddPanel Un panel ha entrado en el
 *   dock, con cualquier comando: añadirlo, soltarlo desde fuera o cargar un
 *   layout que lo trae. Los eventos se emiten con el cambio ya pintado.
 * @property {Subscribe<PanelEvent>} onDidRemovePanel Un panel ha salido del
 *   dock. Moverlo de un grupo a otro no lo saca, y desmontar el dock tampoco
 *   avisa.
 * @property {Subscribe<ActivePanelEvent>} onDidActivePanelChange El panel
 *   activo, el que está a la vista en el grupo con el foco, es otro.
 * @property {Subscribe<GroupEvent>} onDidAddGroup Ha aparecido un grupo, en
 *   el layout principal o en una ventana. Se emite antes que el aviso de los
 *   paneles que entran con él.
 * @property {Subscribe<GroupEvent>} onDidRemoveGroup Ha desaparecido un
 *   grupo: se ha quedado sin paneles o se ha fundido con otro. Se emite
 *   después del aviso de los paneles que salen con él.
 * @property {Subscribe<ActiveGroupEvent>} onDidActiveGroupChange El foco ha
 *   pasado a otro grupo.
 * @property {Subscribe<DragStartEvent>} onDidStartDrag Una pulsación ha
 *   pasado a ser un arrastre: es el momento de resaltar dónde se puede
 *   soltar fuera del dock, como una papelera.
 * @property {Subscribe<DragEndEvent>} onDidEndDrag El arrastre ha terminado,
 *   se haya soltado o se haya cancelado. Si cambia el layout, se emite
 *   después de los eventos de ese cambio.
 * @property {Subscribe<LayoutChange>} onDidLayoutChange Ha cambiado algo del
 *   layout: es el momento de guardarlo. Se emite después de los otros eventos
 *   del mismo cambio.
 * @property {(plugin: DockPlugin) => Dock} use Instala un plugin y devuelve
 *   el dock, para encadenar: `createDock(el).use(floating())`.
 * @property {(width: number, height: number) => void} layout Ajusta el dock a
 *   ese tamaño. Solo hace falta donde no hay `ResizeObserver`: donde lo hay,
 *   el dock sigue por su cuenta el tamaño de su elemento raíz.
 * @property {() => void} dispose Desmonta el dock. Llamarlo más de una vez no tiene efecto.
 */

const ROOT_CLASS = 'dock-root';

/** Docks creados. Da a cada uno un prefijo distinto para los ids de sus elementos. */
let created = 0;

/** @type {Insets} */
const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/**
 * Monta un dock dentro de `container`: pinta el layout, con un grupo por
 * hueco, y dentro de cada grupo el panel que está a la vista.
 *
 * @param {HTMLElement} container
 * @param {DockOptions} [options]
 * @returns {Dock}
 */
export function createDock(container, options = {}) {
  const { components = {}, header = 'tabs', headers = {}, onError = rethrowLater, canDrop } = options;
  let minimumGroupWidth = options.minimumGroupWidth ?? 100;
  let minimumGroupHeight = options.minimumGroupHeight ?? 80;
  const disposables = new DisposableStore();
  // Antes de tocar el DOM: si el layout no es válido, lanza y no queda nada
  // montado.
  const model = disposables.add(new LayoutModel({ layout: options.layout, onListenerError: onError }));

  // `ownerDocument` y no el `document` global: el contenedor puede vivir en una
  // ventana popout, que tiene su propio documento.
  const { ownerDocument } = container;
  const rootClass = options.className ? `${ROOT_CLASS} ${options.className}` : ROOT_CLASS;
  const element = ownerDocument.createElement('div');
  element.className = rootClass;
  container.appendChild(element);
  disposables.add(toDisposable(() => element.remove()));

  /**
   * Raíces en las que pinta el dock: la suya y la de cada ventana que se pinta
   * fuera.
   *
   * @type {Decorations<HTMLElement>}
   */
  const roots = disposables.add(new Decorations(onError));
  roots.add(element);

  /**
   * Cabeceras de los grupos que la tienen, para quien les añade acciones.
   *
   * @type {Decorations<import('./group-view.js').GroupHeader>}
   */
  const groupHeaders = disposables.add(new Decorations(onError));
  // Para soltar en una ventana que no es la del arrastre hay que saber dónde
  // está su página: se apunta cada vez que el puntero entra en una raíz.
  roots.decorate((root) => {
    const calibrate = (/** @type {PointerEvent} */ event) => drag.calibrate(event);
    root.addEventListener('pointerenter', calibrate);
    root.addEventListener('pointerdown', calibrate, true);
    return toDisposable(() => {
      root.removeEventListener('pointerenter', calibrate);
      root.removeEventListener('pointerdown', calibrate, true);
    });
  });
  /** Ventanas que se pintan fuera del dock. @type {Set<HostedWindow>} */
  const hosted = new Set();
  // Se libera después que las capas: lo que quede fuera del dock se va con él.
  disposables.add(
    toDisposable(() => {
      for (const item of [...hosted]) item.dispose();
    }),
  );

  const bus = disposables.add(new MessageBus());

  // El id de un panel puede llevar espacios, y un id del DOM no: cada panel
  // recibe un número.
  const prefix = `dock-${++created}-panel-`;
  /** Id de panel → id de su contenido en el DOM. @type {Map<string, string>} */
  const contentIds = new Map();
  let contents = 0;

  /** @type {Emitter<PanelEvent>} */
  const onDidAddPanel = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<PanelEvent>} */
  const onDidRemovePanel = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<ActivePanelEvent>} */
  const onDidActivePanelChange = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<GroupEvent>} */
  const onDidAddGroup = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<GroupEvent>} */
  const onDidRemoveGroup = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<ActiveGroupEvent>} */
  const onDidActiveGroupChange = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<DragStartEvent>} */
  const onDidStartDrag = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<DragEndEvent>} */
  const onDidEndDrag = disposables.add(new Emitter({ onListenerError: onError }));
  /** @type {Emitter<LayoutChange>} */
  const onDidLayoutChange = disposables.add(new Emitter({ onListenerError: onError }));

  /** Id de grupo → su vista. @type {Map<string, GroupView>} */
  const views = new Map();
  /** Zona de contenido de un grupo → su vista. @type {Map<Element, GroupView>} */
  const bodies = new Map();
  /** @type {GridRender | null} */
  let lastRender = null;
  /** @type {PanelLayer | null} */
  let layer = null;
  /** @type {WindowLayer | null} */
  let windows = null;

  // El grid crea las vistas de los grupos al construirse, y una cabecera
  // propia puede consultar el dock en ese momento, antes de que el grid exista.
  /** @type {Grid | undefined} */
  let grid;
  let locked = Boolean(options.locked);

  const drag = disposables.add(
    new DragController({
      element,
      model,
      getRender: () => lastRender,
      getWindows: () => windows?.areas ?? [],
      getSurfaces: () => windows?.surfaces ?? [],
      rectOf: (state, groupId, floating) => windows?.rectOf(state, groupId, floating),
      layoutOf: (state) => grid?.layoutOf(state) ?? null,
      getGroupView: (groupId) => views.get(groupId),
      // Si falla, no se puede soltar: es lo que menos sorprende.
      canDrop: canDrop && ((candidate) => safely(() => canDrop(candidate), onError) === true),
      onStart: (source) => onDidStartDrag.emit({ source }),
      onEnd: (source, command) => onDidEndDrag.emit({ source, command }),
    }),
  );
  drag.enabled = options.dragAndDrop ?? true;

  /** @param {LayoutCommand} command */
  const run = (command) => {
    model.dispatch(command);
  };

  /** Reparte de nuevo el layout: han cambiado los límites de los grupos. */
  const relimit = () => {
    // Las ventanas, antes: el pintado del layout principal coloca el contenido.
    windows?.refresh();
    grid?.refresh();
  };

  /** @type {Dock} */
  const dock = {
    element,
    bus,
    model,
    addPanel: (panel, { activate, ...target } = {}) => {
      const previous = model.state;
      const state = model.dispatch({ type: 'addPanel', panel, target, activate });
      // El que no estaba: es la forma de dar con él si su id es generado.
      return diffPanels(previous, state).added[0];
    },
    removePanel: (panelId) => run({ type: 'removePanel', panelId }),
    movePanel: (panelId, target) => run({ type: 'movePanel', panelId, target }),
    swapPanels: (panelId, withPanelId) => run({ type: 'swapPanels', panelId, withPanelId }),
    updatePanel: (panelId, changes) => run({ type: 'updatePanel', panelId, changes }),
    setActivePanel: (panelId) => run({ type: 'setActivePanel', panelId }),
    moveGroup: (groupId, target) => run({ type: 'moveGroup', groupId, target }),
    swapGroups: (groupId, withGroupId) => run({ type: 'swapGroups', groupId, withGroupId }),
    updateGroup: (groupId, changes) => run({ type: 'updateGroup', groupId, changes }),
    removeGroup: (groupId) => run({ type: 'removeGroup', groupId }),
    setActiveGroup: (groupId) => run({ type: 'setActiveGroup', groupId }),
    maximizeGroup: (groupId) => run({ type: 'maximizeGroup', groupId }),
    restoreGroup: () => run({ type: 'restoreGroup' }),
    updateWindow: (windowId, changes) => run({ type: 'updateWindow', windowId, changes }),
    removeWindow: (windowId) => run({ type: 'removeWindow', windowId }),
    findPanel: (panelId) => findPanel(model.state, panelId),
    findGroup: (groupId) => findGroup(model.state, groupId),
    findWindow: (windowId) => findWindow(model.state, windowId),
    windowOf: (groupId) => getWindowOf(model.state, groupId),
    contentId: (panelId) => {
      let id = contentIds.get(panelId);
      if (id === undefined) {
        id = prefix + ++contents;
        contentIds.set(panelId, id);
      }
      return id;
    },
    get panels() {
      return getPanels(model.state);
    },
    get groups() {
      return getGroups(model.state);
    },
    get windows() {
      return model.state.windows;
    },
    get activePanel() {
      return getActivePanel(model.state);
    },
    get activeGroup() {
      return getActiveGroup(model.state);
    },
    get maximizedGroup() {
      return getMaximizedGroup(model.state);
    },
    get minimumSize() {
      return grid ? grid.minimumSize : { width: 0, height: 0 };
    },
    toJSON: () => model.toJSON(),
    fromJSON: (layout) => model.fromJSON(layout),
    labels: Object.freeze({
      close: 'Cerrar',
      resize: 'Cambiar tamaño',
      tabs: 'Pestañas',
      window: 'Ventana',
      ...options.labels,
    }),
    get locked() {
      return locked;
    },
    set locked(value) {
      locked = Boolean(value);
      // Las ventanas, antes: el pintado del layout principal coloca el contenido.
      if (windows) windows.locked = locked;
      if (grid) grid.locked = locked;
    },
    get minimumGroupWidth() {
      return minimumGroupWidth;
    },
    set minimumGroupWidth(value) {
      minimumGroupWidth = value;
      relimit();
    },
    get minimumGroupHeight() {
      return minimumGroupHeight;
    },
    set minimumGroupHeight(value) {
      minimumGroupHeight = value;
      relimit();
    },
    get dragAndDrop() {
      return drag.enabled;
    },
    set dragAndDrop(value) {
      drag.enabled = Boolean(value);
    },
    startDrag: (event, source) => drag.start(event, source),
    onDidAddPanel: onDidAddPanel.on,
    onDidRemovePanel: onDidRemovePanel.on,
    onDidActivePanelChange: onDidActivePanelChange.on,
    onDidAddGroup: onDidAddGroup.on,
    onDidRemoveGroup: onDidRemoveGroup.on,
    onDidActiveGroupChange: onDidActiveGroupChange.on,
    onDidStartDrag: onDidStartDrag.on,
    onDidEndDrag: onDidEndDrag.on,
    onDidLayoutChange: onDidLayoutChange.on,
    use: (plugin) => {
      const installed = safely(() => plugin(context), onError);
      if (installed) disposables.add(installed);
      return dock;
    },
    layout: (width, height) => {
      // Hacia abajo: con medio píxel de más, el layout se saldría del contenedor.
      const size = { width: Math.floor(width), height: Math.floor(height) };
      // Las ventanas, antes: el pintado del layout principal coloca el contenido.
      windows?.layout(size.width, size.height);
      grid?.layout(size.width, size.height);
    },
    dispose: () => disposables.dispose(),
  };

  /**
   * Un solo observador por raíz en la que pinta el dock: sigue su tamaño y
   * el de la zona de contenido de cada grupo que se pinta en ella, que cambia
   * si lo hace el alto de su cabecera o la separación entre grupos.
   *
   * Es el de la ventana de esa raíz: el de otra no ve sus elementos.
   *
   * @param {HTMLElement} root
   * @param {(width: number, height: number) => void} onSize
   * @returns {ResizeObserver | null} `null` donde no hay `ResizeObserver`.
   */
  const watch = (root, onSize) => {
    const Observer = root.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) return null;

    return new Observer((entries) => {
      /** @type {DOMRectReadOnly | null} */
      let size = null;
      let moved = false;
      for (const entry of entries) {
        if (entry.target === root) {
          size = entry.contentRect;
          continue;
        }

        const view = bodies.get(entry.target);
        if (!view) continue;
        const before = view.insets;
        view.invalidateInsets();
        const after = view.insets;
        moved ||=
          before.top !== after.top ||
          before.right !== after.right ||
          before.bottom !== after.bottom ||
          before.left !== after.left;
      }

      if (size) {
        onSize(size.width, size.height);
      } else if (moved) {
        paint();
      }
    });
  };
  const observer = watch(element, (width, height) => dock.layout(width, height));
  if (observer) disposables.add(toDisposable(() => observer.disconnect()));

  /**
   * @param {GroupNode} group
   * @param {ResizeObserver | null} [watcher] Observador de la raíz en la que
   *   se pinta el grupo. Por defecto, el del dock.
   * @returns {GridGroupView}
   */
  const createGroupView = (group, watcher = observer) => {
    const view = new GroupView(group, { dock, header, headers, onError, decorations: groupHeaders });
    views.set(group.id, view);
    bodies.set(view.body, view);
    watcher?.observe(view.body);

    // El grid lee los límites en cada cálculo: salen del grupo tal como está
    // en ese momento y, si no los trae, de los del dock. Un máximo propio por
    // debajo del mínimo del dock manda sobre él. El grid trabaja con píxeles
    // enteros.
    let current = group;
    return {
      element: view.element,
      get minimumWidth() {
        return Math.round(Math.min(current.minimumWidth ?? minimumGroupWidth, current.maximumWidth ?? Infinity));
      },
      get maximumWidth() {
        return Math.round(current.maximumWidth ?? Infinity);
      },
      get minimumHeight() {
        return Math.round(Math.min(current.minimumHeight ?? minimumGroupHeight, current.maximumHeight ?? Infinity));
      },
      get maximumHeight() {
        return Math.round(current.maximumHeight ?? Infinity);
      },
      update: (next) => {
        current = next;
        view.update(next);
      },
      dispose: () => {
        // Un grupo que cambia de árbol ya tiene otra vista, creada por el
        // grid al que ha pasado.
        if (views.get(group.id) === view) views.delete(group.id);
        bodies.delete(view.body);
        watcher?.unobserve(view.body);
        view.dispose();
      },
    };
  };

  /**
   * @param {PanelState} panel
   * @returns {PanelRenderer}
   */
  const createRenderer = (panel) => {
    const { component } = panel;
    const renderer =
      component !== undefined &&
      safely(() => {
        const factory = lookup(components, component);
        if (!factory) return undefined;

        const created = factory({ panel, dock });
        // Mejor avisar aquí que fallar al colocarlo, a mitad del pintado.
        if (!created?.element) throw new TypeError(`El componente "${panel.component}" no ha devuelto \`element\``);
        return created;
      }, onError);
    if (renderer) return renderer;

    // Un componente desconocido, o que falla al crearse, no deja el layout a
    // medias: su hueco enseña el nombre que no se ha podido pintar.
    const missing = ownerDocument.createElement('div');
    missing.className = 'dock-panel-missing';
    missing.textContent = panel.component ?? '';
    return { element: missing };
  };

  /**
   * Coloca el contenido de los paneles sobre lo último que se ha pintado: el
   * layout principal y, encima, las ventanas. El de las que se pintan fuera
   * del dock va en la capa de su raíz.
   */
  function paint() {
    if (!lastRender || !layer) return;
    if (!windows || windows.size === 0) {
      layer.render(lastRender);
      return;
    }

    /** @type {Map<string, Slot>} */
    const slots = new Map(lastRender.layout?.groups);
    windows.collect(slots);
    layer.render({ state: lastRender.state, layout: { groups: slots } });
  }

  /**
   * Grupo maximizado que cuenta en el dock. El que está en una ventana que
   * se pinta fuera solo lo está en ella.
   *
   * @param {LayoutState} state
   */
  const maximizedOf = (state) => (windows ? windows.maximizedOf(state) : state.maximizedGroupId);
  const markMaximized = () => element.classList.toggle('dock-maximized', maximizedOf(model.state) !== null);
  markMaximized();

  // Antes de crear el grid, para ir por delante de él en cada cambio: cuando
  // el layout principal se pinta y coloca el contenido, las ventanas ya están
  // en su sitio.
  model.onDidChange((change) => {
    markMaximized();
    windows?.sync(change);
  });

  const sashLabel = dock.labels.resize;
  grid = disposables.add(
    new Grid(element, { model, createGroupView, getMaximized: maximizedOf, locked, sashLabel }),
  );
  layer = disposables.add(
    new PanelLayer(element, {
      model,
      createRenderer,
      getInsets: (groupId) => views.get(groupId)?.insets ?? NO_INSETS,
      getId: dock.contentId,
      // Sin pestaña que lo controle, el contenido no es el panel de ninguna.
      getRole: (groupId) => (views.get(groupId)?.swaps ? 'group' : 'tabpanel'),
      onError,
    }),
  );
  // Después de la capa de paneles: en el DOM, y en el orden del tabulador,
  // las ventanas van detrás del layout principal.
  windows = disposables.add(
    new WindowLayer(element, {
      model,
      createGroupView,
      locked,
      sashLabel,
      label: dock.labels.window,
      onError,
      // Una ventana que le hace sitio a su barra mueve el contenido de sus paneles.
      onDidInset: () => {
        paint();
        drag.refresh();
      },
    }),
  );
  grid.onDidRender((render) => {
    lastRender = render;
    paint();
    // Si el layout cambia a mitad de un arrastre, su destino también.
    drag.refresh();
  });

  const layers = windows;
  const panels = layer;
  const main = grid;

  /**
   * Vuelve a pintar el dock cuando una ventana pasa a pintarse fuera o deja
   * de hacerlo: cambia qué grupo maximizado cuenta en él y dónde va el
   * contenido de los paneles.
   */
  const repaint = () => {
    markMaximized();
    main.refresh();
  };

  /** @type {PluginContext['hostWindow']} */
  const hostWindow = (windowId, container) => {
    const root = container.ownerDocument.createElement('div');
    root.className = `${rootClass} dock-popout`;
    container.appendChild(root);

    /** @param {number} width @param {number} height */
    const layout = (width, height) => {
      // Hacia abajo, como el dock.
      placed.layout(Math.floor(width), Math.floor(height));
      paint();
      drag.refresh();
    };
    const watcher = watch(root, layout);
    const content = panels.addLayer(root);
    const placed = layers.host(windowId, {
      element: root,
      panels: content.element,
      createGroupView: (group) => createGroupView(group, watcher),
    });

    /** @type {HostedWindow} */
    const item = {
      element: root,
      layout,
      dispose: () => {
        if (!hosted.delete(item)) return;

        roots.remove(root);
        placed.dispose();
        // Antes de quitar la capa: lo que está a la vista vuelve a la del
        // dock ya en su sitio.
        repaint();
        content.dispose();
        watcher?.disconnect();
        root.remove();
      },
    };
    hosted.add(item);
    roots.add(root);
    repaint();
    watcher?.observe(root);
    return item;
  };

  /** @type {PluginContext} */
  const context = {
    dock,
    get size() {
      return { width: lastRender?.width ?? 0, height: lastRender?.height ?? 0 };
    },
    decorateWindows: (decorator) => layers.decorate(decorator),
    decorateHeaders: (decorator) => groupHeaders.decorate(decorator),
    decorateRoots: (decorator) => roots.decorate(decorator),
    hostWindow,
    // Si falla, no propone nada y decide el dock.
    addDropResolver: (resolver, options) =>
      drag.addResolver((query) => safely(() => resolver(query), onError), options),
    resolveDrop: (source, target) => drag.resolve(source, target),
    rectOf: (groupId) => lastRender?.layout?.groups.get(groupId) ?? layers.rectOf(model.state, groupId),
    onError,
  };

  // Después del grid, para que cada evento llegue con su cambio ya pintado.
  // Se calculan con los estados del cambio y no con el del modelo: si un
  // listener despacha otro comando, el modelo ya va por delante.
  model.onDidChange((change) => {
    const { added, removed } = diffPanels(change.previous, change.state);
    for (const panel of removed) {
      // Salvo que otro comando ya lo haya traído de vuelta.
      if (!findPanel(model.state, panel.id)) contentIds.delete(panel.id);
      onDidRemovePanel.emit({ panel });
    }
    // Un grupo es el mismo mientras conserva su id. Lo habitual es que los
    // árboles no cambien, y entonces sus listas son el mismo objeto.
    const groupsBefore = getGroups(change.previous);
    const groupsAfter = getGroups(change.state);
    if (groupsBefore !== groupsAfter) {
      for (const group of groupsBefore) {
        if (!findGroup(change.state, group.id)) onDidRemoveGroup.emit({ group });
      }
      for (const group of groupsAfter) {
        if (!findGroup(change.previous, group.id)) onDidAddGroup.emit({ group });
      }
    }
    for (const panel of added) onDidAddPanel.emit({ panel });

    const groupBefore = getActiveGroup(change.previous);
    const groupAfter = getActiveGroup(change.state);
    if (groupAfter?.id !== groupBefore?.id) {
      onDidActiveGroupChange.emit({ group: groupAfter, previous: groupBefore });
    }

    const previous = getActivePanel(change.previous);
    const panel = getActivePanel(change.state);
    if (panel?.id !== previous?.id) onDidActivePanelChange.emit({ panel, previous });

    onDidLayoutChange.emit(change);
  });

  for (const plugin of options.plugins ?? []) dock.use(plugin);

  observer?.observe(element);
  return dock;
}
