import { MessageBus } from '../bus/message-bus.js';
import { DragController } from '../dnd/drag-controller.js';
import { Grid } from '../grid/grid.js';
import { DisposableStore, toDisposable } from '../lifecycle/disposable.js';
import { rethrowLater, safely } from '../lifecycle/safely.js';
import { LayoutModel } from '../model/layout-model.js';
import { GroupView } from './group-view.js';
import { PanelLayer } from './panel-layer.js';

/** @typedef {import('../dnd/drag-controller.js').DragSource} DragSource */
/** @typedef {import('../grid/grid.js').GridGroupView} GridGroupView */
/** @typedef {import('../grid/grid.js').GridRender} GridRender */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').PanelState} PanelState */
/** @typedef {import('../model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./group-view.js').HeaderFactory} HeaderFactory */
/** @typedef {import('./group-view.js').Insets} Insets */
/** @typedef {import('./panel-layer.js').PanelFactory} PanelFactory */
/** @typedef {import('./panel-layer.js').PanelRenderer} PanelRenderer */

/**
 * Textos que el dock pone en su interfaz.
 *
 * @typedef {Object} DockLabels
 * @property {string} close Botón que cierra un panel. Por defecto, `Cerrar`.
 */

/**
 * @typedef {Object} DockOptions
 * @property {string} [className] Clases CSS adicionales para el elemento raíz.
 * @property {LayoutInput} [layout] Layout inicial, guardado o escrito a mano.
 *   Sin él, el dock empieza vacío.
 * @property {Readonly<Record<string, PanelFactory>>} [components] Renderers
 *   de los paneles, por el nombre que cada panel lleva en `component`.
 * @property {string} [header] Cabecera de los grupos que no piden otra:
 *   `tabs` (por defecto), `none` o el nombre de una de `headers`.
 * @property {Readonly<Record<string, HeaderFactory>>} [headers] Cabeceras
 *   propias, por nombre. Un grupo la elige con su opción `header`.
 * @property {boolean} [locked] Si es `true`, los sashes no se pueden
 *   arrastrar.
 * @property {boolean} [dragAndDrop] Con `false`, los paneles y los grupos no
 *   se pueden arrastrar. Por defecto, `true`.
 * @property {number} [minimumGroupWidth] Ancho mínimo de un grupo, en
 *   píxeles. Por defecto, 100.
 * @property {number} [minimumGroupHeight] Alto mínimo de un grupo. Por
 *   defecto, 80.
 * @property {Partial<DockLabels>} [labels]
 * @property {(error: unknown) => void} [onError] Recibe los errores que
 *   lanzan los renderers y las cabeceras propias. Por defecto se relanzan
 *   fuera del pintado, como errores no capturados.
 */

/**
 * @typedef {Object} Dock
 * @property {HTMLElement} element Elemento raíz, hijo de `container`.
 * @property {MessageBus} bus Canal de comunicación entre los paneles de este
 *   dock. Se destruye con él.
 * @property {LayoutModel} model Layout del dock. Se cambia con
 *   `model.dispatch` y se guarda con `model.toJSON`.
 * @property {Readonly<DockLabels>} labels
 * @property {boolean} locked Si es `true`, los sashes no se pueden arrastrar.
 * @property {boolean} dragAndDrop Con `false`, los paneles y los grupos no
 *   se pueden arrastrar, y el arrastre que haya en curso se cancela.
 * @property {(event: PointerEvent, source: DragSource) => boolean} startDrag
 *   Empieza a arrastrar un panel, un grupo o un panel nuevo desde el
 *   `pointerdown` de cualquier elemento, esté o no dentro del dock. Las
 *   cabeceras ya lo hacen solas; sirve para que el contenido de un panel, o
 *   una lista de fuera, tenga su propia asa. El arrastre empieza cuando el
 *   puntero se aleja unos píxeles: hasta entonces sigue siendo una pulsación.
 *   Devuelve `false` si no hay nada que arrastrar.
 * @property {(width: number, height: number) => void} layout Ajusta el dock a
 *   ese tamaño. Solo hace falta donde no hay `ResizeObserver`: donde lo hay,
 *   el dock sigue por su cuenta el tamaño de su elemento raíz.
 * @property {() => void} dispose Desmonta el dock. Llamarlo más de una vez no tiene efecto.
 */

const ROOT_CLASS = 'dock-root';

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
  const {
    components = {},
    header = 'tabs',
    headers = {},
    minimumGroupWidth = 100,
    minimumGroupHeight = 80,
    onError = rethrowLater,
  } = options;
  const disposables = new DisposableStore();
  // Antes de tocar el DOM: si el layout no es válido, lanza y no queda nada
  // montado.
  const model = disposables.add(new LayoutModel({ layout: options.layout }));

  // `ownerDocument` y no el `document` global: el contenedor puede vivir en una
  // ventana popout, que tiene su propio documento.
  const { ownerDocument } = container;
  const element = ownerDocument.createElement('div');
  element.className = options.className ? `${ROOT_CLASS} ${options.className}` : ROOT_CLASS;
  container.appendChild(element);
  disposables.add(toDisposable(() => element.remove()));

  const bus = disposables.add(new MessageBus());

  /** Id de grupo → su vista. @type {Map<string, GroupView>} */
  const views = new Map();
  /** Zona de contenido de un grupo → su vista. @type {Map<Element, GroupView>} */
  const bodies = new Map();
  /** @type {GridRender | null} */
  let lastRender = null;
  /** @type {PanelLayer | null} */
  let layer = null;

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
      layoutOf: (state) => grid?.layoutOf(state) ?? null,
      getGroupView: (groupId) => views.get(groupId),
    }),
  );
  drag.enabled = options.dragAndDrop ?? true;
  /** @type {Dock} */
  const dock = {
    element,
    bus,
    model,
    labels: Object.freeze({ close: 'Cerrar', ...options.labels }),
    get locked() {
      return locked;
    },
    set locked(value) {
      locked = Boolean(value);
      if (grid) grid.locked = locked;
    },
    get dragAndDrop() {
      return drag.enabled;
    },
    set dragAndDrop(value) {
      drag.enabled = Boolean(value);
    },
    startDrag: (event, source) => drag.start(event, source),
    // Hacia abajo: con medio píxel de más, el layout se saldría del contenedor.
    layout: (width, height) => grid?.layout(Math.floor(width), Math.floor(height)),
    dispose: () => disposables.dispose(),
  };

  // Un solo observador para todo el dock: sigue el tamaño del elemento raíz y
  // el de la zona de contenido de cada grupo, que cambia si lo hace el alto
  // de su cabecera o la separación entre grupos.
  const Observer = ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer
    ? new Observer((entries) => {
        /** @type {DOMRectReadOnly | null} */
        let size = null;
        let moved = false;
        for (const entry of entries) {
          if (entry.target === element) {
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
          dock.layout(size.width, size.height);
        } else if (moved && lastRender) {
          layer?.render(lastRender);
        }
      })
    : null;
  if (observer) disposables.add(toDisposable(() => observer.disconnect()));

  /**
   * @param {GroupNode} group
   * @returns {GridGroupView}
   */
  const createGroupView = (group) => {
    const view = new GroupView(group, { dock, header, headers, onError });
    views.set(group.id, view);
    bodies.set(view.body, view);
    observer?.observe(view.body);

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
        views.delete(group.id);
        bodies.delete(view.body);
        observer?.unobserve(view.body);
        view.dispose();
      },
    };
  };

  /**
   * @param {PanelState} panel
   * @returns {PanelRenderer}
   */
  const createRenderer = (panel) => {
    const factory = panel.component !== undefined && Object.hasOwn(components, panel.component)
      ? components[panel.component]
      : undefined;
    const renderer =
      factory &&
      safely(() => {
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

  grid = disposables.add(new Grid(element, { model, createGroupView, locked }));
  layer = disposables.add(
    new PanelLayer(element, {
      model,
      createRenderer,
      getInsets: (groupId) => views.get(groupId)?.insets ?? NO_INSETS,
      onError,
    }),
  );
  grid.onDidRender((render) => {
    lastRender = render;
    layer?.render(render);
    // Si el layout cambia a mitad de un arrastre, su destino también.
    drag.refresh();
  });

  observer?.observe(element);
  return dock;
}
