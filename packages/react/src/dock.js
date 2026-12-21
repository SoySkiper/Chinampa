import { createDock } from '@chinampa/core';
import {
  Component,
  Suspense,
  createElement,
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { DockContext, PanelSizeContext } from './context.js';
import { MountStore, SizeStore } from './mounts.js';

/** @typedef {import('@chinampa/core').ActivePanelEvent} ActivePanelEvent */
/** @typedef {import('@chinampa/core').DockLabels} DockLabels */
/** @typedef {import('@chinampa/core').DockPlugin} DockPlugin */
/** @typedef {import('@chinampa/core').DropCandidate} DropCandidate */
/** @typedef {import('@chinampa/core').GroupNode} GroupNode */
/** @typedef {import('@chinampa/core').HeaderFactory} HeaderFactory */
/** @typedef {import('@chinampa/core').LayoutChange} LayoutChange */
/** @typedef {import('@chinampa/core').LayoutInput} LayoutInput */
/** @typedef {import('@chinampa/core').PanelEvent} PanelEvent */
/** @typedef {import('@chinampa/core').PanelFactory} PanelFactory */
/** @typedef {import('@chinampa/core').PanelState} PanelState */
/** @typedef {import('./context.js').DockHandle} DockHandle */
/** @typedef {import('./mounts.js').HeaderMount} HeaderMount */
/** @typedef {import('./mounts.js').PanelMount} PanelMount */

/**
 * Props que recibe el componente de un panel.
 *
 * @typedef {Object} PanelProps
 * @property {PanelState} panel Datos del panel: su id, su título y sus
 *   parámetros. Es otro objeto cada vez que cambian.
 * @property {DockHandle} dock Para cambiar el layout o hablar con otros
 *   paneles por `dock.bus`. Es el mismo que devuelve `useDock`.
 * @property {boolean} visible `false` mientras el panel está detrás de otra
 *   pestaña de su grupo. El componente sigue montado y conserva su estado:
 *   sirve para pausar lo que no hace falta mientras no se ve.
 * @property {Document} ownerDocument Documento en el que está pintado el
 *   panel: el de la página o, si está en una ventana popout, el de esa
 *   ventana. Cambia cuando el panel sale a una o vuelve, sin que el componente
 *   se desmonte: lo que cuelgue de `document` o de `window`, como un listener
 *   o un menú, tiene que ir al de aquí (`ownerDocument.defaultView` es su
 *   ventana).
 */

/**
 * Props que recibe el componente de una cabecera.
 *
 * Una cabecera no cambia de documento: si su grupo sale a una ventana popout,
 * se monta otra allí. El documento en el que está es el de cualquiera de sus
 * elementos (`element.ownerDocument`).
 *
 * @typedef {Object} HeaderProps
 * @property {GroupNode} group El grupo, con sus paneles y el que está a la
 *   vista. Es otro objeto cada vez que cambian.
 * @property {DockHandle} dock
 */

/** @typedef {import('react').ComponentType<PanelProps>} PanelComponent */
/** @typedef {import('react').ComponentType<HeaderProps>} HeaderComponent */

/**
 * Cabecera con opciones.
 *
 * @typedef {Object} HeaderOptions
 * @property {HeaderComponent} component
 * @property {boolean} [swap] Con `true`, el grupo intercambia en lugar de
 *   apilar, igual que uno sin cabecera. Es lo que conviene a una cabecera que
 *   no deja elegir entre varios paneles.
 */

/**
 * Lo que no dice otra cosa se puede cambiar en cualquier momento.
 *
 * @typedef {Object} DockProps
 * @property {string} [className] Clases CSS del contenedor del dock, que es
 *   el que le da tamaño: el dock ocupa todo su contenedor.
 * @property {import('react').CSSProperties} [style] Estilos del contenedor.
 *   También sirve para las variables `--dock-*`.
 * @property {LayoutInput} [defaultLayout] Layout con el que empieza el dock.
 *   Solo se lee al montar: después manda el dock, y se cambia con sus métodos.
 * @property {LayoutInput} [layout] Layout que el dock tiene que enseñar. Al
 *   montar hace de `defaultLayout`, y cada vez que la prop pasa a ser otro
 *   objeto el dock lo carga, salvo que ya sea el que tiene. Es para llevar
 *   el layout en un almacén o en la URL: `onLayoutChange` guarda
 *   `dock.toJSON()` y la prop lo devuelve. Entre un cambio de la prop y el
 *   siguiente sigue mandando el dock: lo que hace el usuario no espera a
 *   que la prop lo confirme.
 * @property {Readonly<Record<string, PanelComponent>>} [components]
 *   Componentes de los paneles, por el nombre que cada panel lleva en
 *   `component`. Se pueden cambiar, quitar y añadir después: un panel cuyo
 *   componente llega más tarde enseña su hueco hasta entonces.
 * @property {Readonly<Record<string, HeaderComponent | HeaderOptions>>} [headers]
 *   Cabeceras propias, por nombre. Un grupo la elige con su opción `header`.
 *   Un nombre que se añade después vale para los grupos que la pidan desde
 *   entonces: el que ya enseña sus pestañas porque no la encontró se queda
 *   con ellas hasta su siguiente cambio.
 * @property {string} [header] Cabecera de los grupos que no piden otra:
 *   `tabs` (por defecto), `none` o el nombre de una de `headers`. Solo se lee
 *   al montar.
 * @property {boolean} [locked] Con `true`, los sashes no se pueden arrastrar.
 * @property {boolean} [dragAndDrop] Con `false`, los paneles y los grupos no
 *   se pueden arrastrar. Por defecto, `true`.
 * @property {(candidate: DropCandidate) => boolean} [canDrop] Decide dónde se
 *   puede soltar lo que se arrastra. Si no devuelve `true`, ese destino no
 *   admite soltar.
 * @property {number} [minimumGroupWidth] Ancho mínimo de un grupo, en
 *   píxeles. Por defecto, 100.
 * @property {number} [minimumGroupHeight] Alto mínimo de un grupo. Por
 *   defecto, 80.
 * @property {Partial<DockLabels>} [labels] Textos de la interfaz del dock.
 *   Solo se leen al montar.
 * @property {readonly DockPlugin[]} [plugins] Plugins del dock, como
 *   `floating()` de `@chinampa/core/floating`. Solo se leen al montar.
 * @property {(error: unknown) => void} [onError] Recibe los errores de los
 *   componentes de paneles y cabeceras, de `canDrop` y de los callbacks de
 *   los eventos. Sin ella se relanzan como errores no capturados.
 * @property {(event: PanelEvent) => void} [onAddPanel] Un panel ha entrado en
 *   el dock.
 * @property {(event: PanelEvent) => void} [onRemovePanel] Un panel ha salido
 *   del dock.
 * @property {(event: ActivePanelEvent) => void} [onActivePanelChange] El
 *   panel activo es otro.
 * @property {(change: LayoutChange) => void} [onLayoutChange] Ha cambiado
 *   algo del layout: es el momento de guardarlo.
 */

// En el servidor no hay DOM en el que montar el dock, y React 18 avisa si
// encuentra ahí un `useLayoutEffect`.
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** @param {unknown} error */
function rethrowLater(error) {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * @template T
 * @param {Readonly<Record<string, T>> | undefined} record
 * @param {string} name
 * @returns {T | undefined}
 */
const own = (record, name) => (record && Object.hasOwn(record, name) ? record[name] : undefined);

/**
 * @param {HeaderComponent | HeaderOptions | undefined} entry
 * @returns {Partial<HeaderOptions>}
 */
function headerOptions(entry) {
  if (!entry) return {};
  // Un componente también puede ser un objeto (`memo`, `forwardRef`), pero no
  // tiene `component`.
  return typeof entry === 'object' && 'component' in entry ? entry : { component: entry };
}

/**
 * Elemento que el dock coloca y en el que React pinta. Sale del documento del
 * dock, que puede no ser el de la página si está en una ventana popout.
 *
 * @param {DockHandle} dock
 */
function createHost(dock) {
  const element = dock.element.ownerDocument.createElement('div');
  // El componente ocupa todo su sitio sin que tenga que pedirlo.
  element.className = 'dock-host';
  return element;
}

/**
 * @typedef {Object} BoundaryProps
 * @property {(error: unknown) => void} onError
 * @property {import('react').ReactNode} fallback Lo que se pinta si falla.
 * @property {import('react').ReactNode} [children]
 */

/**
 * Un componente que falla al pintarse no se lleva por delante el dock ni el
 * resto de la aplicación: el error va a `onError` y su sitio enseña `fallback`.
 *
 * @extends {Component<BoundaryProps, { failed: boolean }>}
 */
class Boundary extends Component {
  /** @type {{ failed: boolean }} */
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  /** @param {unknown} error */
  componentDidCatch(error) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Lo que React pinta en uno de los sitios del dock. Cada sitio lleva su
 * propio límite de errores y su propio `Suspense`: un componente que falla,
 * o uno cargado con `lazy` que aún no ha llegado, deja vacío su sitio y no
 * el dock entero.
 *
 * @param {import('react').ReactNode} content
 * @param {import('react').ReactNode} fallback Lo que se pinta si falla.
 * @param {(error: unknown) => void} onError
 * @param {HTMLElement} element
 */
const renderInto = (content, fallback, onError, element) =>
  createPortal(
    createElement(Boundary, { onError, fallback }, createElement(Suspense, { fallback: null }, content)),
    element,
  );

/**
 * @typedef {Object} PanelSlotProps
 * @property {PanelMount} mount
 * @property {PanelComponent | undefined} component
 * @property {DockHandle} dock
 * @property {(error: unknown) => void} onError
 */

/**
 * Contenido de un panel, pintado en el sitio que le ha dado el dock. Como el
 * dock no cambia ese sitio de padre al mover el panel, React tampoco lo
 * desmonta: el componente conserva su estado.
 */
const PanelSlot = memo(function PanelSlot(/** @type {PanelSlotProps} */ { mount, component, dock, onError }) {
  // Lo mismo que enseña el dock en un panel cuyo componente no existe.
  const missing = createElement('div', { className: 'dock-panel-missing' }, mount.name);
  const { panel, visible, ownerDocument } = mount;
  const content = component ? createElement(component, { panel, dock, visible, ownerDocument }) : missing;
  return renderInto(
    createElement(PanelSizeContext.Provider, { value: mount.size }, content),
    missing,
    onError,
    mount.element,
  );
});

/**
 * @typedef {Object} HeaderSlotProps
 * @property {HeaderMount} mount
 * @property {HeaderComponent | undefined} component
 * @property {DockHandle} dock
 * @property {(error: unknown) => void} onError
 */

/** Cabecera propia de un grupo, pintada en el sitio que le ha dado el dock. */
const HeaderSlot = memo(function HeaderSlot(/** @type {HeaderSlotProps} */ { mount, component, dock, onError }) {
  const content = component ? createElement(component, { group: mount.group, dock }) : null;
  return renderInto(content, null, onError, mount.element);
});

/**
 * Dock de `@chinampa/core` como componente de React.
 *
 * Monta un dock dentro de un `div` y pinta el contenido de los paneles y las
 * cabeceras propias con portales, dentro del árbol de React de la aplicación:
 * les llega su contexto y conservan su estado mientras el panel exista, se
 * mueva a donde se mueva.
 *
 * La `ref` entrega el dock del core, con sus métodos, consultas y eventos.
 * Está disponible desde el primer efecto de quien lo monta.
 *
 * @type {import('react').ForwardRefExoticComponent<DockProps & import('react').RefAttributes<DockHandle>>}
 */
export const Dock = forwardRef(
  /**
   * @param {DockProps} props
   * @param {import('react').ForwardedRef<DockHandle>} ref
   */
  function Dock(props, ref) {
    const { className, style, components, headers, locked, dragAndDrop, layout } = props;
    const { minimumGroupWidth = 100, minimumGroupHeight = 80 } = props;

    const [store] = useState(() => new MountStore());
    const mounts = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    const [dock, setDock] = useState(/** @type {DockHandle | null} */ (null));
    // El dock recién creado, antes de que React vuelva a pintar con él.
    const instance = useRef(/** @type {DockHandle | null} */ (null));
    // El último valor de la prop `layout` que el dock ya ha cargado.
    const loaded = useRef(/** @type {LayoutInput | undefined} */ (undefined));
    const container = useRef(/** @type {HTMLDivElement | null} */ (null));

    // Lo que el dock llama más tarde (callbacks, `canDrop`) usa siempre las
    // props del último pintado. Este efecto va antes que el que crea el dock.
    const latest = useRef(props);
    useIsomorphicLayoutEffect(() => {
      latest.current = props;
    });

    const [report] = useState(() => (/** @type {unknown} */ error) => {
      const { onError } = latest.current;
      if (onError) onError(error);
      else rethrowLater(error);
    });

    useIsomorphicLayoutEffect(() => {
      const element = container.current;
      if (!element) return undefined;
      const initial = latest.current;

      // Cada renderer del core solo crea un sitio y lo apunta en el almacén:
      // el componente lo pinta React, con las props de ese momento. Por eso
      // hay renderer para cualquier nombre: si su componente no está, el
      // sitio enseña el hueco, y lo pinta en cuanto llegue.
      /** @type {(name: string) => PanelFactory} */
      const panelFactory =
        (name) =>
        ({ panel, dock: owner }) => {
          const host = createHost(owner);
          const { ownerDocument } = host;
          const size = new SizeStore();
          const key = store.add({ kind: 'panel', name, element: host, panel, visible: false, ownerDocument, size });
          return {
            element: host,
            update: (next) => store.update(key, { panel: next }),
            layout: (width, height) => size.set(width, height),
            setVisible: (visible) => store.update(key, { visible }),
            // El portal sigue al elemento: React no desmonta el componente.
            setDocument: (next) => store.update(key, { ownerDocument: next }),
            dispose: () => store.remove(key),
          };
        };

      // Una cabecera que no está, en cambio, deja al grupo con sus pestañas:
      // el core tiene que saber si el nombre existe.
      /** @type {(name: string) => HeaderFactory | undefined} */
      const headerFactory = (name) => {
        if (!own(latest.current.headers, name)) return undefined;

        return ({ group, dock: owner }) => {
          const host = createHost(owner);
          const key = store.add({ kind: 'header', name, element: host, group });
          return {
            element: host,
            get swap() {
              return headerOptions(own(latest.current.headers, name)).swap === true;
            },
            update: (next) => store.update(key, { group: next }),
            dispose: () => store.remove(key),
          };
        };
      };

      loaded.current = initial.layout;
      const created = createDock(element, {
        layout: initial.layout ?? initial.defaultLayout,
        components: panelFactory,
        headers: headerFactory,
        header: initial.header,
        locked: initial.locked,
        dragAndDrop: initial.dragAndDrop,
        canDrop: (candidate) => {
          const { canDrop } = latest.current;
          return canDrop ? canDrop(candidate) : true;
        },
        minimumGroupWidth: initial.minimumGroupWidth,
        minimumGroupHeight: initial.minimumGroupHeight,
        labels: initial.labels,
        plugins: initial.plugins,
        onError: report,
      });
      created.onDidAddPanel((event) => latest.current.onAddPanel?.(event));
      created.onDidRemovePanel((event) => latest.current.onRemovePanel?.(event));
      created.onDidActivePanelChange((event) => latest.current.onActivePanelChange?.(event));
      created.onDidLayoutChange((change) => latest.current.onLayoutChange?.(change));

      instance.current = created;
      // Desde un efecto de layout, React vuelve a pintar antes que el
      // navegador: el dock no llega a verse sin el contenido de sus paneles.
      setDock(created);
      return () => {
        instance.current = null;
        setDock(null);
        created.dispose();
      };
    }, [store, report]);

    // Va después del efecto que crea el dock: la `ref` ya lo tiene cuando se
    // ejecutan los efectos de quien monta `<Dock>`.
    useImperativeHandle(ref, () => /** @type {DockHandle} */ (instance.current), [dock]);

    useIsomorphicLayoutEffect(() => {
      if (dock) dock.locked = Boolean(locked);
    }, [dock, locked]);

    useIsomorphicLayoutEffect(() => {
      if (dock) dock.dragAndDrop = dragAndDrop ?? true;
    }, [dock, dragAndDrop]);

    useIsomorphicLayoutEffect(() => {
      if (dock && dock.minimumGroupWidth !== minimumGroupWidth) dock.minimumGroupWidth = minimumGroupWidth;
      if (dock && dock.minimumGroupHeight !== minimumGroupHeight) dock.minimumGroupHeight = minimumGroupHeight;
    }, [dock, minimumGroupWidth, minimumGroupHeight]);

    useIsomorphicLayoutEffect(() => {
      if (!dock || layout === undefined || layout === loaded.current) return;

      loaded.current = layout;
      // Lo normal es que la prop traiga de vuelta lo que el dock acaba de
      // decir en `onLayoutChange`: cargarlo otra vez sería otro cambio, y
      // otro aviso, sin fin.
      if (JSON.stringify(layout) === JSON.stringify(dock.toJSON())) return;
      try {
        dock.fromJSON(layout);
      } catch (error) {
        // Un layout que no vale no se lleva por delante la aplicación.
        report(error);
      }
    }, [dock, layout, report]);

    return createElement(
      'div',
      { ref: container, className, style },
      dock &&
        createElement(
          DockContext.Provider,
          { value: dock },
          mounts.map((mount) =>
            mount.kind === 'panel'
              ? createElement(PanelSlot, {
                  key: mount.key,
                  mount,
                  component: own(components, mount.name),
                  dock,
                  onError: report,
                })
              : createElement(HeaderSlot, {
                  key: mount.key,
                  mount,
                  component: headerOptions(own(headers, mount.name)).component,
                  dock,
                  onError: report,
                }),
          ),
        ),
    );
  },
);
