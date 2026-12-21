// Un plugin usa el core solo por su entrada, como lo haría una aplicación:
// así se compila aparte y lo que pesa no cuenta en el core.
import { findGroup, findPanel, getWindowOf } from '../index.js';

/** @typedef {import('../index.js').DockPlugin} DockPlugin */
/** @typedef {import('../index.js').GroupNode} GroupNode */
/** @typedef {import('../index.js').LayoutNode} LayoutNode */

/**
 * @typedef {Object} FloatingOptions
 * @property {number} [width] Ancho, en píxeles, de la ventana que se abre al
 *   soltar algo con Mayús. Por defecto, 400.
 * @property {number} [height] Su alto. Por defecto, 300.
 * @property {number} [barHeight] Alto, en píxeles, de la barra de las
 *   ventanas que la llevan. Por defecto, 20. Con 0 no hay barra.
 */

/**
 * Asas de una ventana: el nombre de cada una y de qué bordes tira (`-1`, el
 * izquierdo o el de arriba; `1`, el derecho o el de abajo). Las esquinas van
 * al final, para quedar por encima de los lados.
 *
 * @type {ReadonlyArray<readonly [name: string, x: number, y: number]>}
 */
const HANDLES = [
  ['n', 0, -1],
  ['s', 0, 1],
  ['e', 1, 0],
  ['w', -1, 0],
  ['ne', 1, -1],
  ['nw', -1, -1],
  ['se', 1, 1],
  ['sw', -1, 1],
];

/** Punto de la ventana que queda bajo el puntero al soltarla con Mayús: sobre su cabecera. */
const GRIP = { x: 60, y: 16 };

/** Controles de una cabecera que se pulsan: desde ellos no se mueve la ventana. */
const INTERACTIVE = 'button, a, input, select, textarea';

/**
 * @param {number} value
 * @param {number} min Manda si es mayor que `max`.
 * @param {number} max
 */
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

/**
 * @param {LayoutNode} node
 * @returns {GroupNode}
 */
const firstGroup = (node) => (node.type === 'group' ? node : firstGroup(node.children[0]));

/** Eventos con los que termina un gesto. */
const ENDS = /** @type {const} */ (['pointerup', 'pointercancel', 'lostpointercapture']);

/**
 * Sigue al puntero desde un `pointerdown` hasta que se suelta.
 *
 * @param {PointerEvent} event
 * @param {HTMLElement} target Elemento que captura el puntero mientras tanto.
 * @param {(dx: number, dy: number) => void} onMove Recibe cuánto se ha movido
 *   el puntero desde que se pulsó.
 */
function track(event, target, onMove) {
  const { pointerId, clientX, clientY } = event;

  /** @param {PointerEvent} moved */
  const move = (moved) => {
    if (moved.pointerId === pointerId) onMove(moved.clientX - clientX, moved.clientY - clientY);
  };
  /** @param {PointerEvent} ended */
  const end = (ended) => {
    if (ended.pointerId !== pointerId) return;

    target.removeEventListener('pointermove', move);
    for (const type of ENDS) target.removeEventListener(type, end);
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
  };

  try {
    // Con el puntero capturado, sus eventos siguen llegando aunque pase por
    // encima de un iframe o salga de la ventana.
    target.setPointerCapture(pointerId);
  } catch {
    // El puntero ya no está pulsado.
    return;
  }
  target.addEventListener('pointermove', move);
  for (const type of ENDS) target.addEventListener(type, end);
}

/**
 * Plugin de ventanas flotantes. El core ya pinta las ventanas del layout y
 * deja soltar en ellas; este plugin añade los gestos para manejarlas:
 *
 * - Arrastrar la cabecera de una ventana, fuera de sus pestañas, la mueve.
 * - La ventana que no es un solo grupo con cabecera lleva arriba una barra, y
 *   es la barra la que la mueve: si sus grupos no tienen cabecera, no habría
 *   de dónde cogerla, y si tiene varios, la cabecera de cada uno arrastra ese
 *   grupo, como en el layout principal.
 * - Ocho asas, en sus lados y sus esquinas, le cambian el tamaño.
 * - Arrastrar con Mayús una pestaña o la cabecera de un grupo lo suelta en
 *   una ventana nueva, donde esté el puntero.
 * - Arrastrar con Mayús la cabecera de una ventana arrastra su grupo, para
 *   acoplarlo otra vez: en el layout principal o en otra ventana.
 *
 * Las ventanas se mueven dentro del dock, no bajan del tamaño mínimo de sus
 * grupos ni pasan del máximo. Con `dock.locked` no se les cambia el tamaño, y con
 * `dock.dragAndDrop` en `false` no se mueven. La que tiene el grupo
 * maximizado ocupa todo el dock: ni se mueve ni cambia de tamaño hasta que
 * vuelve a su sitio.
 *
 * Una ventana que se pinta fuera del dock, como las popout, no es de este
 * plugin: no tiene asas, y su cabecera arrastra el grupo, como las del layout
 * principal. Con Mayús, lo que se suelta sobre el dock también flota.
 *
 * Sin el plugin, las ventanas se abren y se mueven con el API:
 * `dock.movePanel(id, { position: 'window' })` y `dock.updateWindow`.
 *
 * @param {FloatingOptions} [options]
 * @returns {DockPlugin}
 */
export function floating({ width = 400, height = 300, barHeight = 20 } = {}) {
  return (context) => {
    const { dock } = context;

    /**
     * Pone la ventana encima de las demás, si no lo está ya.
     *
     * @param {string} id
     */
    const raise = (id) => {
      const { state } = dock.model;
      const owner = dock.findWindow(id);
      if (owner && (state.activeGroupId === null || getWindowOf(state, state.activeGroupId) !== owner)) {
        dock.setActiveGroup(firstGroup(owner.root).id);
      }
    };

    /**
     * Empieza un gesto sobre una ventana. Todos sus cambios van con el mismo
     * número de gesto: quien deshace los cuenta como un solo paso.
     *
     * @param {string} windowId
     * @returns {(changes: import('../index.js').WindowChanges) => void}
     */
    const gestureOn = (windowId) => {
      const gesture = dock.model.createGesture();
      return (changes) => void dock.model.dispatch({ type: 'updateWindow', windowId, changes }, gesture);
    };

    /** Ventanas que flotan sobre el dock: las que se pintan fuera no cuentan. @type {Set<string>} */
    const floats = new Set();

    /**
     * Con un grupo maximizado en el dock, ninguna ventana se mueve: la que lo
     * tiene lo ocupa entero, y a las demás las tapa. El que está maximizado
     * en una ventana que se pinta fuera no tapa nada del dock.
     */
    const covered = () => {
      const group = dock.maximizedGroup;
      if (!group) return false;

      const owner = getWindowOf(dock.model.state, group.id);
      return !owner || floats.has(owner.id);
    };

    const decoration = context.decorateWindows((frame) => {
      const { id, element } = frame;
      if (frame.hosted) return undefined;

      floats.add(id);

      const bar = element.ownerDocument.createElement('div');
      bar.className = 'dock-window-bar';
      bar.style.height = `${barHeight}px`;
      element.prepend(bar);

      /**
       * La barra está en la ventana que no es un solo grupo con cabecera, y
       * mientras no tenga el grupo maximizado.
       */
      const fit = () => {
        const root = dock.findWindow(id)?.root;
        const shown =
          barHeight > 0 &&
          !element.classList.contains('dock-window-maximized') &&
          !(root?.type === 'group' && element.querySelector('.dock-group-header'));
        bar.hidden = !shown;
        frame.inset = shown ? barHeight : 0;
      };
      fit();
      // Después de cada cambio, ya pintado.
      const watching = dock.onDidLayoutChange(fit);

      /**
       * La barra mueve la ventana. Donde no la hay, la mueve la cabecera de
       * su grupo, que ahí no lo arrastra: en fase de captura, antes de que
       * la cabecera empiece su arrastre.
       *
       * @param {PointerEvent} event
       */
      const onHeaderDown = (event) => {
        if (event.button !== 0 || event.defaultPrevented || !dock.dragAndDrop) return;

        // No usa `instanceof`: el evento puede venir de otra ventana.
        const origin = /** @type {Partial<Element> | null} */ (event.target);
        if (origin !== bar) {
          const header = origin?.closest?.('.dock-group-header');
          const tab = origin?.closest?.('[data-panel-id]');
          if (!bar.hidden || event.shiftKey || !header) return;
          if (origin?.closest?.(INTERACTIVE) || (tab && header.contains(tab))) return;
        }

        event.preventDefault();
        if (origin === bar) raise(id);
        if (covered()) return;

        const start = frame.rect;
        const update = gestureOn(id);
        track(event, element, (dx, dy) => {
          const size = context.size;
          if (!dock.findWindow(id)) return;

          update({
            x: clamp(start.x + dx, 0, size.width - start.width),
            y: clamp(start.y + dy, 0, size.height - start.height),
          });
        });
      };
      element.addEventListener('pointerdown', onHeaderDown, true);

      const handles = HANDLES.map(([name, pullX, pullY]) => {
        const handle = element.ownerDocument.createElement('div');
        handle.className = `dock-window-resize dock-window-resize-${name}`;
        handle.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || dock.locked) return;

          // Evita que el arrastre seleccione texto.
          event.preventDefault();
          raise(id);
          const start = frame.rect;
          const update = gestureOn(id);
          track(event, handle, (dx, dy) => {
            const size = context.size;
            const minimum = frame.minimumSize;
            const maximum = frame.maximumSize;
            if (!dock.findWindow(id)) return;

            let { x, y, width: w, height: h } = start;
            const right = x + w;
            const bottom = y + h;
            if (pullX > 0) w = clamp(w + dx, minimum.width, Math.min(size.width - x, maximum.width));
            if (pullX < 0) {
              x = clamp(x + dx, Math.max(0, right - maximum.width), right - minimum.width);
              w = right - x;
            }
            if (pullY > 0) h = clamp(h + dy, minimum.height, Math.min(size.height - y, maximum.height));
            if (pullY < 0) {
              y = clamp(y + dy, Math.max(0, bottom - maximum.height), bottom - minimum.height);
              h = bottom - y;
            }
            update({ x, y, width: w, height: h });
          });
        });
        element.appendChild(handle);
        return handle;
      });

      return {
        dispose: () => {
          floats.delete(id);
          watching.dispose();
          bar.remove();
          frame.inset = 0;
          element.removeEventListener('pointerdown', onHeaderDown, true);
          for (const handle of handles) handle.remove();
        },
      };
    });

    const resolver = context.addDropResolver(({ source, state, x, y, shiftKey, windowId }) => {
      // Sobre una ventana que se pinta fuera del dock no flota nada.
      if (windowId !== undefined) return undefined;

      // Lo que está acoplado flota con Mayús. El grupo que es todo lo que
      // hay en una ventana que ya flota, al revés: sin Mayús se queda
      // flotando, y con ella se acopla. El que comparte ventana con otros se
      // arrastra como los del layout principal.
      const dragged = 'groupId' in source ? source.groupId : undefined;
      const from = dragged === undefined ? undefined : getWindowOf(state, dragged);
      const floating = from !== undefined && floats.has(from.id) && from.root.id === dragged;
      if (shiftKey === floating) return undefined;

      // Lo que ya es todo lo que hay en su ventana se la lleva consigo, con
      // el tamaño que tiene.
      let group = 'groupId' in source ? findGroup(state, source.groupId) : undefined;
      if ('panelId' in source) {
        const found = findPanel(state, source.panelId)?.group;
        if (found?.panels.length === 1) group = found;
      }
      const owner = group && getWindowOf(state, group.id);
      const own = owner && owner.root === group ? owner : undefined;

      const size = context.size;
      return {
        key: 'floating',
        target: {
          position: 'window',
          bounds: {
            x: clamp(x - GRIP.x, 0, size.width - (own?.width ?? width)),
            y: clamp(y - GRIP.y, 0, size.height - (own?.height ?? height)),
            ...(own ? {} : { width, height }),
          },
        },
      };
    });

    return {
      dispose: () => {
        decoration.dispose();
        resolver.dispose();
      },
    };
  };
}
