// Un plugin usa el core solo por su entrada, como lo haría una aplicación:
// así se compila aparte y lo que pesa no cuenta en el core.
import { findGroup, findPanel, getWindowOf } from '../index.js';

/** @typedef {import('../index.js').Disposable} Disposable */
/** @typedef {import('../index.js').DockPlugin} DockPlugin */
/** @typedef {import('../index.js').GroupNode} GroupNode */
/** @typedef {import('../index.js').LayoutNode} LayoutNode */
/** @typedef {import('../index.js').LayoutWindow} LayoutWindow */
/** @typedef {import('../index.js').WindowFrame} WindowFrame */

/**
 * @typedef {Object} PopoutOptions
 * @property {number} [width] Ancho, en píxeles, de la ventana que se abre al
 *   soltar fuera algo que aún no está pintado. Por defecto, 600.
 * @property {number} [height] Su alto. Por defecto, 400.
 * @property {(window: LayoutWindow) => string} [title] Título de la ventana
 *   del navegador. Por defecto, el del panel que está a la vista en su primer
 *   grupo.
 * @property {(popup: Window, window: LayoutWindow) => void} [onOpen] Se llama
 *   con cada ventana del navegador recién abierta, ya con los estilos de la
 *   página y con sus paneles dentro: es donde añadirle lo que el plugin no
 *   copia.
 * @property {(window: LayoutWindow) => void} [onBlocked] Se llama cuando el
 *   navegador no deja abrir una ventana y se queda flotando en el dock, a la
 *   espera de un gesto: es el momento de decírselo al usuario. Mientras
 *   espera, su marco lleva la clase `dock-window-blocked`.
 * @property {boolean} [bare] Con `true`, la popout que es un solo grupo con
 *   un solo panel no enseña la cabecera de ese grupo: su título ya está en
 *   la barra de la ventana. Sin cabecera no hay de dónde arrastrar el panel
 *   de vuelta: vuelve al cerrar la ventana, o con el API. Por defecto,
 *   `false`.
 */

/** Punto de la ventana que queda bajo el puntero al soltar fuera: sobre su cabecera. */
const GRIP = { x: 60, y: 16 };

/** Cada cuántos milisegundos se mira si una ventana se ha movido o se ha cerrado. */
const POLL = 500;

/** Lo que ocupa la ventana entera, lleve las clases que lleve. */
const FILL = 'position:fixed;inset:0;width:auto;height:auto;margin:0';

/** Hojas de estilo de un documento. */
const STYLES = 'link[rel~="stylesheet"], style';

/** Milisegundos que una ventana recién abierta espera, sin verse, a sus hojas `<link>`. */
const STYLES_TIMEOUT = 1500;

/**
 * Gestos con los que el navegador deja abrir una ventana. Se atienden al
 * soltar, cuando el dock ya ha hecho lo suyo con la pulsación: abrirla cambia
 * de documento lo que hay bajo el puntero.
 */
const GESTURES = /** @type {const} */ (['pointerup', 'keyup']);

/** @typedef {{ x: number, y: number, width: number, height: number }} Bounds */

const MEASURES = /** @type {const} */ (['x', 'y', 'width', 'height']);

/**
 * @param {LayoutNode} node
 * @returns {GroupNode}
 */
const firstGroup = (node) => (node.type === 'group' ? node : firstGroup(node.children[0]));

/**
 * Las reglas de una hoja de estilo, como texto.
 *
 * @param {CSSStyleSheet | null | undefined} sheet
 */
function textOf(sheet) {
  try {
    return [...(sheet?.cssRules ?? [])].map((rule) => rule.cssText).join('\n');
  } catch {
    // Una hoja de otro origen no deja leer sus reglas.
    return '';
  }
}

/**
 * Copia los atributos de un elemento a otro, y le quita los que sobran. Los
 * que atienden eventos no: su código es de la página.
 *
 * @param {Element} from
 * @param {Element} to
 */
function copyAttributes(from, to) {
  for (const name of to.getAttributeNames()) {
    if (!from.hasAttribute(name)) to.removeAttribute(name);
  }
  for (const name of from.getAttributeNames()) {
    if (!name.startsWith('on')) to.setAttribute(name, from.getAttribute(name) ?? '');
  }
}

/**
 * Viste una ventana nueva como la página y la mantiene así mientras está
 * abierta:
 *
 * - Sus `<html>` y `<body>` llevan los atributos de los de la página.
 * - Su cabecera lleva una copia de cada hoja de estilo: las de la página, las
 *   del shadow root en el que esté el dock y las que se adoptan por código.
 * - `container` lleva las clases del elemento que contiene al dock y las
 *   variables CSS que este tenga en su `style`.
 *
 * Las reglas que se añaden por código a una hoja ya copiada (`insertRule`) y
 * las hojas que se adoptan después (`adoptedStyleSheets`) no avisan: se
 * copian cada vez que se llama a `refresh`.
 *
 * Mientras cargan las hojas `<link>` con las que se abre, `container` no se
 * ve: así su contenido no sale un instante sin estilos.
 *
 * @param {HTMLElement} element Raíz del dock.
 * @param {HTMLElement} container Elemento de la ventana nueva en el que se
 *   pinta.
 * @returns {Disposable & { refresh: () => void }}
 */
function dress(element, container) {
  const page = element.ownerDocument;
  const target = container.ownerDocument;
  const parent = element.parentElement;
  /** Hoja de la página → su copia. @type {Map<Node, HTMLLinkElement & HTMLStyleElement>} */
  const copies = new Map();
  /** Hoja adoptada por código → su copia. @type {Map<CSSStyleSheet, HTMLStyleElement>} */
  const adopted = new Map();
  /** Hojas `<link>` del principio que aún no han cargado. */
  let loading = 0;
  let opening = true;

  const loaded = () => {
    if (loading > 0 && --loading === 0) container.style.opacity = '';
  };

  /**
   * Copia una hoja de estilo, en el sitio de su copia anterior si la tenía.
   *
   * @param {Node} node
   */
  const put = (node) => {
    const source = /** @type {HTMLLinkElement & HTMLStyleElement} */ (node);
    if (!source.matches?.(STYLES)) return;

    const copy = /** @type {HTMLLinkElement & HTMLStyleElement} */ (target.importNode(source, true));
    if (source.href) {
      // Completa: la ventana nueva no tiene la dirección de la página.
      copy.href = source.href;
      if (opening) {
        loading++;
        copy.addEventListener('load', loaded, { once: true });
        copy.addEventListener('error', loaded, { once: true });
      }
    } else if (!source.textContent) {
      // Las reglas que se añadieron por código no están en su texto.
      copy.textContent = textOf(source.sheet);
    }

    const previous = copies.get(node);
    if (previous) previous.replaceWith(copy);
    else target.head.appendChild(copy);
    copies.set(node, copy);
  };

  const sync = () => {
    copyAttributes(page.documentElement, target.documentElement);
    copyAttributes(page.body, target.body);

    container.className = parent?.className ?? '';
    container.style.cssText = loading > 0 ? `${FILL};opacity:0` : FILL;
    const style = parent?.style;
    for (let index = 0; style && index < style.length; index++) {
      const name = style[index];
      if (name.startsWith('--')) container.style.setProperty(name, style.getPropertyValue(name));
    }
  };

  // El dock puede estar en un shadow root, con sus estilos dentro.
  const scope = /** @type {Document | ShadowRoot} */ (element.getRootNode());
  const scopes = [...new Set([page, scope])];

  /** Copia lo que cambia en las hojas sin avisar. */
  const refresh = () => {
    for (const [node, copy] of copies) {
      const source = /** @type {HTMLLinkElement & HTMLStyleElement} */ (node);
      // Solo las que se rellenan por código: las demás dicen lo que tienen.
      if (source.href || source.textContent) continue;
      const text = textOf(source.sheet);
      if (copy.textContent !== text) copy.textContent = text;
    }

    const sheets = scopes.flatMap((root) => [...(root.adoptedStyleSheets ?? [])]);
    for (const [sheet, copy] of adopted) {
      if (sheets.includes(sheet)) continue;
      copy.remove();
      adopted.delete(sheet);
    }
    for (const sheet of sheets) {
      let copy = adopted.get(sheet);
      if (!copy) {
        copy = target.head.appendChild(target.createElement('style'));
        adopted.set(sheet, copy);
      }
      const text = textOf(sheet);
      if (copy.textContent !== text) copy.textContent = text;
    }
  };

  for (const root of scopes) {
    for (const node of root.querySelectorAll(STYLES)) put(node);
  }
  opening = false;
  refresh();
  sync();
  // Por si alguna no llega a avisar.
  const view = page.defaultView;
  const timer =
    loading > 0
      ? view?.setTimeout(() => {
          loading = 1;
          loaded();
        }, STYLES_TIMEOUT)
      : undefined;

  const Observer = page.defaultView?.MutationObserver;
  const observer =
    Observer &&
    new Observer((records) => {
      for (const { target: changed, addedNodes, removedNodes } of records) {
        for (const node of removedNodes) {
          copies.get(node)?.remove();
          copies.delete(node);
        }
        for (const node of addedNodes) put(node);
        // Lo que cambia en una hoja ya copiada: su texto o sus atributos.
        for (const node of [changed, changed.parentNode]) {
          if (node && copies.has(node)) put(node);
        }
      }
      sync();
    });
  observer?.observe(page.head, { attributes: true, characterData: true, childList: true, subtree: true });
  for (const watched of [page.documentElement, page.body, parent]) {
    if (watched) observer?.observe(watched, { attributes: true });
  }

  return {
    refresh,
    dispose: () => {
      observer?.disconnect();
      view?.clearTimeout(timer);
    },
  };
}

/**
 * Plugin de ventanas popout: saca una ventana del layout a una ventana propia
 * del navegador, para llevarla a otra pantalla.
 *
 * Una ventana del layout es popout si lleva `popout: true`. Mientras lo sea,
 * el plugin la tiene abierta en una ventana del navegador, con los estilos de
 * la página, y el dock pinta ahí sus grupos: se arrastra entre ella y el dock
 * como entre dos zonas del mismo layout, y los paneles conservan su contenido.
 *
 * - Soltar una pestaña o la cabecera de un grupo fuera de todas las ventanas
 *   lo saca a una popout, donde esté el puntero.
 * - Con el API, es una ventana más: `dock.movePanel(id, { position: 'window',
 *   popout: true })` saca un panel, y `dock.updateWindow(id, { popout: true })`
 *   saca una ventana que flota. Con `popout: false`, vuelve.
 * - Cerrar la ventana del navegador no cierra sus paneles: vuelven al dock, en
 *   una ventana flotante.
 * - Las medidas de una popout son de pantalla. El plugin las apunta en el
 *   layout cuando el usuario la mueve o le cambia el tamaño, de forma que al
 *   guardar el layout y cargarlo vuelve a abrirse donde estaba. Y al revés:
 *   `dock.updateWindow` con otras medidas mueve la ventana del navegador y
 *   le cambia el tamaño, hasta donde el navegador deje.
 *
 * El navegador solo deja abrir una ventana durante un gesto del usuario, y
 * una por gesto. La que no puede abrirse, como las de un layout recién
 * cargado, espera flotando en el dock al siguiente clic o a la siguiente
 * tecla de la página; si ni así se abre, se queda flotando y deja de ser
 * popout. Mientras espera, su marco lleva la clase `dock-window-blocked`, y
 * `onBlocked` avisa.
 *
 * Al salir de la página, sus popout se cierran: lo que pintan es suyo.
 *
 * Sin el plugin, una ventana con `popout: true` flota sobre el dock como las
 * demás.
 *
 * @param {PopoutOptions} [options]
 * @returns {DockPlugin}
 */
export function popout({ width = 600, height = 400, title, onOpen, onBlocked, bare = false } = {}) {
  return (context) => {
    const { dock, onError } = context;
    const page = dock.element.ownerDocument;
    const view = page.defaultView;
    // Sin ventana no hay desde dónde abrir otra.
    if (!view) return undefined;

    /**
     * Id de ventana del layout → la del navegador en la que está.
     *
     * `gesture` es el gesto con el que se apunta lo que el usuario hace con
     * ella, mientras no para: moverla de un sitio a otro es un solo paso.
     * `asked` son las medidas del layout que la ventana ya conoce: las que
     * se le pidieron o las que ella misma dijo.
     *
     * @type {Map<string, Disposable & {
     *   popup: Window, root: HTMLElement, styles: { refresh: () => void },
     *   asked: Bounds, seen?: Bounds, gesture?: number,
     * }>}
     */
    const open = new Map();
    /** Las que el navegador no ha dejado abrir, a la espera de un gesto. @type {Set<string>} */
    const blocked = new Set();
    /** Marcos de las ventanas que flotan sobre el dock. @type {Set<WindowFrame>} */
    const frames = new Set();

    /** Señala los marcos de las ventanas que esperan un gesto para salir. */
    const mark = () => {
      for (const frame of frames) frame.element.classList.toggle('dock-window-blocked', blocked.has(frame.id));
    };
    const framing = context.decorateWindows((frame) => {
      if (frame.hosted) return undefined;

      frames.add(frame);
      mark();
      return { dispose: () => frames.delete(frame) };
    });

    /**
     * El navegador no ha dejado abrir una ventana: espera flotando.
     *
     * @param {LayoutWindow} item
     */
    const block = (item) => {
      blocked.add(item.id);
      try {
        onBlocked?.(item);
      } catch (error) {
        onError(error);
      }
    };
    /** @type {number | undefined} */
    let timer;
    let waiting = false;
    /** `1` mientras se pone al día; `2` si mientras tanto el layout ha vuelto a cambiar. */
    let busy = 0;

    /** @param {LayoutWindow} item */
    const titleOf = (item) => {
      const group = firstGroup(item.root);
      const panel = group.panels.find(({ id }) => id === group.activePanelId);
      try {
        if (title) return title(item);
      } catch (error) {
        onError(error);
      }
      return panel?.title ?? panel?.id ?? '';
    };

    /**
     * Medidas con las que una ventana que deja de ser popout flota en el
     * centro del dock: las suyas eran de pantalla.
     *
     * @param {LayoutWindow} item
     */
    const centered = (item) => {
      const size = context.size;
      return {
        popout: false,
        x: Math.max(0, Math.round((size.width - item.width) / 2)),
        y: Math.max(0, Math.round((size.height - item.height) / 2)),
      };
    };

    /**
     * Cierra la ventana del navegador de una popout, sin tocar el layout.
     *
     * @param {string} id
     */
    const release = (id) => {
      const entry = open.get(id);
      if (!entry) return;

      open.delete(id);
      entry.dispose();
      if (open.size === 0) view.clearInterval(timer);
    };

    /**
     * La ventana del navegador ya no está: lo que tenía vuelve al dock.
     *
     * @param {string} id
     */
    const bringBack = (id) => {
      release(id);
      const item = dock.findWindow(id);
      if (item?.popout) dock.updateWindow(id, centered(item));
    };

    /**
     * Apunta en el layout dónde deja el usuario cada ventana, y recoge las
     * que se han cerrado.
     */
    const poll = () => {
      for (const [id, entry] of [...open]) {
        const { popup, seen } = entry;
        if (popup.closed) {
          bringBack(id);
          continue;
        }

        // Lo que sus hojas de estilo cambian sin avisar.
        entry.styles.refresh();

        const bounds = { x: popup.screenX, y: popup.screenY, width: popup.innerWidth, height: popup.innerHeight };
        // Minimizada o recién abierta, sus medidas no dicen dónde está.
        if (popup.document.hidden || !bounds.width || !bounds.height) continue;

        entry.seen = bounds;
        // Lo primero que dice es lo que el navegador hizo con lo que se le
        // pidió, que puede no ser lo mismo: solo cuenta lo que cambia después.
        if (seen && MEASURES.some((key) => bounds[key] !== seen[key])) {
          entry.gesture ??= dock.model.createGesture();
          // Lo dice ella: no hay que pedírselo de vuelta.
          entry.asked = bounds;
          dock.model.dispatch({ type: 'updateWindow', windowId: id, changes: bounds }, entry.gesture);
        } else {
          // Se ha quedado quieta: lo siguiente es otro gesto.
          entry.gesture = undefined;
        }
      }
    };

    /**
     * Lleva a la ventana del navegador las medidas del layout que no conoce:
     * las que cambia `updateWindow`.
     *
     * @param {NonNullable<ReturnType<typeof open.get>>} entry
     * @param {LayoutWindow} item
     */
    const place = (entry, item) => {
      const { popup, asked } = entry;
      if (MEASURES.every((key) => item[key] === asked[key])) return;

      entry.asked = { x: item.x, y: item.y, width: item.width, height: item.height };
      try {
        if (item.x !== asked.x || item.y !== asked.y) popup.moveTo(item.x, item.y);
        if (item.width !== asked.width || item.height !== asked.height) {
          // `resizeTo` cuenta los bordes de la ventana; las medidas, no.
          popup.resizeTo(
            item.width + popup.outerWidth - popup.innerWidth,
            item.height + popup.outerHeight - popup.innerHeight,
          );
        }
      } catch {
        // Hay navegadores que no dejan.
      }
      // Como al abrirla: lo que el navegador haga con lo que se le pide no se
      // apunta.
      entry.seen = undefined;
    };

    /**
     * Quita la cabecera del grupo que es toda su ventana, si así se ha pedido.
     *
     * @param {HTMLElement} root
     * @param {LayoutWindow} item
     */
    const strip = (root, { root: tree }) =>
      root.classList.toggle('dock-popout-bare', bare && tree.type === 'group' && tree.panels.length === 1);

    /**
     * Abre la ventana del navegador de una popout y pinta la ventana en ella.
     *
     * @param {LayoutWindow} item
     * @returns {boolean} `false` si el navegador no la deja abrir.
     */
    const launch = (item) => {
      const { id } = item;
      /** @type {Window | null} */
      let popup = null;
      try {
        // Sin dirección: una página en blanco del mismo origen, que se rellena
        // desde aquí.
        popup = view.open('', '', `popup,left=${item.x},top=${item.y},width=${item.width},height=${item.height}`);
      } catch {
        // Hay navegadores que lo dicen así.
      }
      if (!popup || popup.closed) return false;

      const target = popup.document;
      const container = target.body.appendChild(target.createElement('div'));
      const styles = dress(dock.element, container);
      target.title = titleOf(item);
      const hosted = context.hostWindow(id, container);
      strip(hosted.element, item);
      // El usuario la cierra, o la recarga: en los dos casos se queda vacía.
      const onHide = () => bringBack(id);
      popup.addEventListener('pagehide', onHide);

      const opened = popup;
      open.set(id, {
        popup,
        root: hosted.element,
        styles,
        asked: { x: item.x, y: item.y, width: item.width, height: item.height },
        dispose: () => {
          opened.removeEventListener('pagehide', onHide);
          styles.dispose();
          // Antes de cerrarla: el contenido de sus paneles vuelve al dock.
          hosted.dispose();
          opened.close();
        },
      });
      if (open.size === 1) timer = view.setInterval(poll, POLL);

      try {
        onOpen?.(popup, item);
      } catch (error) {
        onError(error);
      }
      return true;
    };

    /**
     * Espera, o deja de esperar, un gesto con el que abrir las que faltan.
     *
     * @param {boolean} on
     */
    const wait = (on) => {
      if (on === waiting) return;

      waiting = on;
      for (const type of GESTURES) {
        if (on) page.addEventListener(type, retry, true);
        else page.removeEventListener(type, retry, true);
      }
    };

    /** Con un gesto del usuario, abre las que el navegador no dejó abrir. */
    function retry() {
      for (const id of [...blocked]) {
        // El navegador abre una por gesto: las demás esperan al siguiente.
        if (view?.navigator.userActivation?.isActive === false) break;

        blocked.delete(id);
        const item = dock.findWindow(id);
        // Ni con un gesto: se queda en el dock.
        if (item?.popout && !launch(item)) dock.updateWindow(id, centered(item));
      }
      mark();
      wait(blocked.size > 0);
    }

    /** Deja abiertas las ventanas popout del layout, y solo esas. */
    const reconcile = () => {
      if (busy) {
        busy = 2;
        return;
      }

      try {
        do {
          busy = 1;
          /** @type {Map<string, LayoutWindow>} */
          const wanted = new Map();
          for (const item of dock.windows) {
            if (item.popout) wanted.set(item.id, item);
          }
          for (const id of [...open.keys()]) {
            if (!wanted.has(id)) release(id);
          }
          for (const id of [...blocked]) {
            if (!wanted.has(id)) blocked.delete(id);
          }
          for (const [id, item] of wanted) {
            const entry = open.get(id);
            if (entry) {
              entry.popup.document.title = titleOf(item);
              strip(entry.root, item);
              place(entry, item);
            } else if (!blocked.has(id) && !launch(item)) {
              block(item);
            }
          }
        } while (busy > 1);
      } finally {
        busy = 0;
      }
      mark();
      wait(blocked.size > 0);
    };

    const closeAll = () => {
      for (const id of [...open.keys()]) release(id);
    };
    /** @param {PageTransitionEvent} event */
    const onShow = (event) => {
      // La página vuelve tal como se dejó, pero sus ventanas se cerraron.
      if (event.persisted) reconcile();
    };
    view.addEventListener('pagehide', closeAll);
    view.addEventListener('pageshow', onShow);

    const resolver = context.addDropResolver(
      ({ source, state, screenX, screenY }) => {
        /** @type {GroupNode | undefined} */
        let from;
        if ('groupId' in source) from = findGroup(state, source.groupId);
        else if ('panelId' in source) from = findPanel(state, source.panelId)?.group;

        // Lo que ya es todo lo que hay en su ventana se la lleva consigo.
        const whole = from && ('groupId' in source || from.panels.length === 1);
        const owner = from && whole ? getWindowOf(state, from.id) : undefined;
        const own = owner && owner.root === from ? owner : undefined;
        // Y la que ya está fuera se mueve por su barra de título.
        if (own && open.has(own.id)) return undefined;

        // Sale con el tamaño que tiene en el dock.
        const rect = from && context.rectOf(from.id);
        return {
          key: 'popout',
          target: {
            position: 'window',
            popout: true,
            bounds: {
              x: Math.round(screenX - GRIP.x),
              y: Math.round(screenY - GRIP.y),
              ...(own ? {} : { width: rect?.width ?? width, height: rect?.height ?? height }),
            },
          },
        };
      },
      { outside: true },
    );

    const listening = dock.onDidLayoutChange(reconcile);
    reconcile();

    return {
      dispose: () => {
        listening.dispose();
        resolver.dispose();
        framing.dispose();
        blocked.clear();
        wait(false);
        view.removeEventListener('pagehide', closeAll);
        view.removeEventListener('pageshow', onShow);
        closeAll();
      },
    };
  };
}
