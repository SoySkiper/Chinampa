// Un plugin usa el core solo por su entrada, como lo haría una aplicación:
// así se compila aparte y lo que pesa no cuenta en el core.
import { getWindowOf } from '../index.js';

/** @typedef {import('../index.js').DockPlugin} DockPlugin */
/** @typedef {import('../index.js').GroupNode} GroupNode */
/** @typedef {import('../index.js').LayoutTarget} LayoutTarget */
/** @typedef {import('../index.js').PanelLocation} PanelLocation */
/** @typedef {import('../index.js').Rect} Rect */
/** @typedef {import('../index.js').WindowFrame} WindowFrame */

/** @typedef {'left' | 'right' | 'top' | 'bottom'} Side */

/**
 * Atajos del plugin. Cada uno es una combinación como `Shift+F6`: los
 * modificadores (`Ctrl`, `Alt`, `Shift`, `Meta`) y, al final, la tecla, con el
 * nombre que le da `KeyboardEvent.key`. En los cuatro que llevan flecha solo
 * se dan los modificadores: la tecla es la flecha del lado al que va. Con
 * `null`, el atajo no existe.
 *
 * @typedef {Object} KeyboardKeys
 * @property {string | null} focusNext Lleva el foco al grupo siguiente. Por
 *   defecto, `F6`.
 * @property {string | null} focusPrevious Al grupo anterior. `Shift+F6`.
 * @property {string | null} content Desde una pestaña, lleva el foco al
 *   contenido de su grupo. `Tab`.
 * @property {string | null} header Desde el contenido, de vuelta a su
 *   pestaña. `Shift+Tab`.
 * @property {string | null} move Con una flecha, mueve el panel hacia ese
 *   lado. `Shift`.
 * @property {string | null} split Con una flecha, saca el panel a un hueco
 *   nuevo a ese lado de su grupo. `Ctrl+Shift`.
 * @property {string | null} moveWindow Con una flecha, mueve la ventana en la
 *   que está el panel. `Alt`.
 * @property {string | null} resizeWindow Con una flecha, le cambia el tamaño.
 *   `Alt+Shift`.
 * @property {string | null} maximize Maximiza el grupo del panel, o lo
 *   devuelve a su sitio. `Shift+Enter`.
 * @property {string | null} restore Devuelve a su sitio el grupo maximizado.
 *   `Escape`.
 * @property {string | null} float Saca el panel a una ventana o, si ya está
 *   en una, lo devuelve al layout. `Alt+Enter`.
 */

/**
 * @typedef {Object} KeyboardOptions
 * @property {Partial<KeyboardKeys>} [keys] Atajos que cambian o, con `null`,
 *   que se quitan. Los demás se quedan como están.
 */

/** @type {KeyboardKeys} */
const KEYS = {
  focusNext: 'F6',
  focusPrevious: 'Shift+F6',
  content: 'Tab',
  header: 'Shift+Tab',
  move: 'Shift',
  split: 'Ctrl+Shift',
  moveWindow: 'Alt',
  resizeWindow: 'Alt+Shift',
  maximize: 'Shift+Enter',
  restore: 'Escape',
  float: 'Alt+Enter',
};

/** Atajos que llevan flecha. */
const WITH_ARROW = ['move', 'split', 'moveWindow', 'resizeWindow'];

/** @type {Readonly<Record<string, Side>>} */
const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

/** Píxeles que se mueve o crece una ventana con cada pulsación. */
const STEP = 16;

/** Donde se escribe: ahí las teclas son del texto. */
const EDITABLE = 'input, select, textarea, [contenteditable]';

/**
 * La combinación, con los modificadores en un orden fijo: así dos formas de
 * escribir la misma coinciden.
 *
 * @param {readonly string[]} parts Modificadores y tecla, en cualquier orden.
 */
const comboOf = (parts) =>
  [
    ...MODIFIERS.filter((modifier) => parts.includes(modifier)),
    // Una letra es la misma tecla con Mayús y sin ella.
    ...parts.filter((part) => part && !MODIFIERS.includes(part)).map((key) => (key.length === 1 ? key.toUpperCase() : key)),
  ].join('+');

/**
 * @param {number} value
 * @param {number} min Manda si es mayor que `max`.
 * @param {number} max
 */
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

/**
 * Un rectángulo como dos tramos: el del eje en el que se busca y el del otro.
 *
 * @param {Rect} rect
 * @param {boolean} horizontal
 * @returns {[start: number, end: number, crossStart: number, crossEnd: number]}
 */
const spans = ({ x, y, width, height }, horizontal) =>
  horizontal ? [x, x + width, y, y + height] : [y, y + height, x, x + width];

/**
 * Plugin de teclado: lo que el puntero hace arrastrando, con atajos.
 *
 * Con el foco en cualquier parte del dock:
 *
 * - `F6` y `Mayús+F6` llevan el foco al grupo siguiente y al anterior: a su
 *   pestaña a la vista o, si el grupo no tiene pestañas, a su contenido.
 *
 * Con el foco en una pestaña, o en el contenido de un panel (en el envoltorio,
 * no en lo que haya dentro, que tiene sus propias teclas):
 *
 * - `Tab` pasa de la pestaña al contenido de su grupo, y `Mayús+Tab` vuelve.
 * - `Mayús+flecha` mueve el panel hacia ese lado: dentro de su tira de
 *   pestañas, al grupo vecino o, si no hay vecino, a un hueco nuevo. Con un
 *   grupo que intercambia en lugar de apilar, cambia de sitio con él.
 * - `Ctrl+Mayús+flecha` lo saca a un hueco nuevo a ese lado de su grupo.
 * - `Mayús+Enter` maximiza su grupo o lo devuelve a su sitio, y `Escape` lo
 *   devuelve.
 * - `Alt+Enter` lo saca a una ventana o, si ya está en una, lo devuelve al
 *   layout. `Alt+flecha` mueve esa ventana y `Alt+Mayús+flecha` le cambia el
 *   tamaño.
 *
 * Mover respeta lo mismo que arrastrar: la opción `canDrop` del dock, y nada
 * se mueve con `dragAndDrop` en `false`. Con `locked` no cambia el tamaño de
 * las ventanas. Después de cada atajo, el foco sigue al panel.
 *
 * Los atajos valen también en las ventanas que se pintan fuera del dock, como
 * las popout, y `F6` pasa por sus grupos. Esas ventanas no se mueven ni
 * cambian de tamaño con el teclado: eso es cosa del sistema.
 *
 * @param {KeyboardOptions} [options]
 * @returns {DockPlugin}
 */
export function keyboard(options = {}) {
  /** Combinación → atajo y, si lleva flecha, su lado. @type {Map<string, [name: string, side?: Side]>} */
  const bindings = new Map();
  for (const [name, keys] of Object.entries({ ...KEYS, ...options.keys })) {
    if (typeof keys !== 'string') continue;

    const parts = keys.split('+');
    if (WITH_ARROW.includes(name)) {
      for (const [arrow, side] of Object.entries(ARROWS)) bindings.set(comboOf([...parts, arrow]), [name, side]);
    } else {
      bindings.set(comboOf(parts), [name]);
    }
  }

  return (context) => {
    const { dock } = context;

    /** Raíces en las que pinta el dock: la suya y las de las ventanas que se pintan fuera. @type {Set<HTMLElement>} */
    const roots = new Set();

    /** Id de ventana → su marco. @type {Map<string, WindowFrame>} */
    const frames = new Map();
    const decoration = context.decorateWindows((frame) => {
      frames.set(frame.id, frame);
      return { dispose: () => frames.delete(frame.id) };
    });

    /**
     * El elemento de un panel que encaja con `selector`, en la raíz en la
     * que esté.
     *
     * @param {string} selector
     * @param {string} panelId
     */
    const query = (selector, panelId) => {
      for (const root of roots) {
        const found = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(selector)]).find(
          // Solo de este dock: un panel puede tener otro dock dentro.
          (item) => item.dataset.panelId === panelId && item.closest('.dock-root') === root,
        );
        if (found) return found;
      }
      return undefined;
    };

    /**
     * Pestaña de un panel en la cabecera de su grupo, si la tiene.
     *
     * @param {string} panelId
     */
    const tabOf = (panelId) => query('.dock-group-header [data-panel-id]', panelId);

    /**
     * Envoltorio del contenido de un panel, si ya se ha creado.
     *
     * @param {string} panelId
     */
    const contentOf = (panelId) => query(':scope > .dock-panels > .dock-panel', panelId);

    /**
     * Da el foco a un elemento.
     *
     * @param {HTMLElement | undefined} target
     * @returns {boolean} `false` si no lo ha recibido.
     */
    const focus = (target) => {
      if (!target) return false;

      const { ownerDocument } = target;
      // El teclado es de la ventana del navegador que tiene el foco: si el
      // elemento está en otra, se le pide que pase delante.
      if (!ownerDocument.hasFocus()) ownerDocument.defaultView?.focus();
      target.focus();
      return /** @type {Document | ShadowRoot} */ (target.getRootNode()).activeElement === target;
    };

    /**
     * Lleva el foco a un panel: a su pestaña o, si no la tiene, a su contenido.
     *
     * @param {string} panelId
     */
    const focusPanel = (panelId) => focus(tabOf(panelId)) || focus(contentOf(panelId));

    /**
     * Panel sobre el que actúa una tecla, según dónde esté el foco: el de la
     * pestaña que lo tiene, el que está a la vista si el foco está en otra
     * parte de la cabecera, o el del contenido si lo tiene su envoltorio. Con
     * el foco dentro del contenido, ninguno: esas teclas son suyas.
     *
     * @param {HTMLElement} target
     * @param {HTMLElement} root Raíz en la que está.
     * @returns {PanelLocation | undefined}
     */
    const anchorOf = (target, root) => {
      const header = target.closest('.dock-group-header');
      if (!header) {
        const own = target.classList.contains('dock-panel') && target.parentElement?.parentElement === root;
        return own ? dock.findPanel(target.dataset.panelId ?? '') : undefined;
      }
      if (target.closest(EDITABLE)) return undefined;

      const cell = /** @type {HTMLElement | null} */ (header.closest('.dock-grid-cell'));
      const group = dock.findGroup(cell?.dataset.groupId ?? '');
      const tab = /** @type {HTMLElement | null} */ (target.closest('[data-panel-id]'));
      const panelId = tab && header.contains(tab) ? tab.dataset.panelId : group?.activePanelId;
      return dock.findPanel(panelId ?? '');
    };

    /**
     * Grupo que queda más cerca de `group` por ese lado, en su mismo árbol:
     * el layout principal o su ventana.
     *
     * @param {GroupNode} group
     * @param {Side} side
     * @returns {GroupNode | undefined}
     */
    const neighborOf = (group, side) => {
      const { state } = dock.model;
      const rect = context.rectOf(group.id);
      if (!rect) return undefined;

      const horizontal = side === 'left' || side === 'right';
      const forward = side === 'right' || side === 'bottom';
      const from = spans(rect, horizontal);
      const owner = getWindowOf(state, group.id);
      /** @type {GroupNode | undefined} */
      let best;
      let bestGap = Infinity;
      let bestOverlap = 0;
      for (const other of dock.groups) {
        const otherRect = other === group || getWindowOf(state, other.id) !== owner ? undefined : context.rectOf(other.id);
        if (!otherRect) continue;

        const to = spans(otherRect, horizontal);
        const gap = forward ? to[0] - from[1] : from[0] - to[1];
        // Lo que comparten en el otro eje: sin nada en común, no es vecino.
        const overlap = Math.min(from[3], to[3]) - Math.max(from[2], to[2]);
        if (gap < 0 || overlap <= 0 || gap > bestGap || (gap === bestGap && overlap <= bestOverlap)) continue;

        best = other;
        bestGap = gap;
        bestOverlap = overlap;
      }
      return best;
    };

    /**
     * Lleva el foco al grupo siguiente o al anterior, en el orden en que se
     * leen: los del layout principal y después los de las ventanas.
     *
     * @param {1 | -1} step
     */
    const cycle = (step) => {
      const { groups } = dock;
      if (groups.length === 0) return false;

      const index = groups.findIndex((group) => group.id === dock.activeGroup?.id);
      const next = groups[(index + step + groups.length) % groups.length];
      // Antes de darle el foco: si lo tapaba el grupo maximizado, deja de taparlo.
      dock.setActiveGroup(next.id);
      focusPanel(next.activePanelId);
      return true;
    };

    /**
     * @param {string} name Atajo.
     * @param {Side | undefined} side Lado de la flecha, si la lleva.
     * @param {PanelLocation} at Panel sobre el que actúa.
     * @param {HTMLElement} target Elemento que tiene el foco.
     * @returns {boolean} `false` si el atajo no ha hecho nada.
     */
    const run = (name, side, { panel, group, index }, target) => {
      const tab = tabOf(panel.id);
      const owner = getWindowOf(dock.model.state, group.id);

      /**
       * Mueve el panel a `destination`, si el dock lo permite, y el foco va
       * con él.
       *
       * @param {LayoutTarget} destination
       */
      const drop = (destination) => {
        const command = context.resolveDrop({ panelId: panel.id }, destination);
        if (!command) return false;

        dock.model.dispatch(command);
        focusPanel(panel.id);
        return true;
      };

      if (name === 'content') return target === tab && focus(contentOf(group.activePanelId));
      if (name === 'header') return target !== tab && focus(tab);
      if (name === 'restore') {
        if (!dock.maximizedGroup) return false;
        dock.restoreGroup();
        return true;
      }
      if (name === 'maximize') {
        if (dock.maximizedGroup?.id === group.id) {
          dock.restoreGroup();
        } else {
          // El panel de la pestaña con el foco es el que se va a ver.
          dock.setActivePanel(panel.id);
          dock.maximizeGroup(group.id);
        }
        return true;
      }
      if (name === 'float') return drop(owner ? { position: 'right' } : { position: 'window' });
      if (!side) return false;

      const horizontal = side === 'left' || side === 'right';
      if (name === 'split') return group.panels.length > 1 && drop({ groupId: group.id, position: side });
      if (name === 'move') {
        // Donde se escribe de derecha a izquierda, las tiras se ven al revés.
        const rtl = target.ownerDocument.defaultView?.getComputedStyle(target).direction === 'rtl';
        const forward = horizontal && (side === 'right') !== rtl;
        // Con pestañas, primero recorre su tira.
        const to = index + (forward ? 1 : -1);
        if (tab && horizontal && to >= 0 && to < group.panels.length) return drop({ groupId: group.id, index: to });

        const neighbor = neighborOf(group, side);
        // Al vecino entra por el extremo de la tira por el que llega.
        if (neighbor) return drop({ groupId: neighbor.id, index: forward ? 0 : undefined });
        return group.panels.length > 1 && drop({ groupId: group.id, position: side });
      }

      // Lo que queda es de la ventana. La que tiene el grupo maximizado ocupa
      // todo el dock: ni se mueve ni cambia de tamaño. Tampoco la que se pinta
      // fuera del dock, que es del sistema.
      const frame = owner && frames.get(owner.id);
      // Sin medidas, el dock aún no tiene tamaño.
      if (!frame || frame.hosted || !frame.rect.width || dock.maximizedGroup) return false;

      const { x, y, width, height } = frame.rect;
      const size = context.size;
      const dx = horizontal ? (side === 'left' ? -STEP : STEP) : 0;
      const dy = horizontal ? 0 : side === 'top' ? -STEP : STEP;
      if (name === 'moveWindow') {
        if (!dock.dragAndDrop) return false;
        dock.updateWindow(frame.id, {
          x: clamp(x + dx, 0, size.width - width),
          y: clamp(y + dy, 0, size.height - height),
        });
      } else {
        if (dock.locked) return false;
        const minimum = frame.minimumSize;
        const maximum = frame.maximumSize;
        dock.updateWindow(frame.id, {
          width: clamp(width + dx, minimum.width, Math.min(size.width - x, maximum.width)),
          height: clamp(height + dy, minimum.height, Math.min(size.height - y, maximum.height)),
        });
      }
      return true;
    };

    /**
     * @param {KeyboardEvent} event
     * @param {HTMLElement} root Raíz en la que se ha oído.
     */
    const onKeyDown = (event, root) => {
      if (event.defaultPrevented) return;

      const binding = bindings.get(
        comboOf([
          event.ctrlKey ? 'Ctrl' : '',
          event.altKey ? 'Alt' : '',
          event.shiftKey ? 'Shift' : '',
          event.metaKey ? 'Meta' : '',
          event.key,
        ]),
      );
      // No usa `instanceof`: el evento puede venir de otra ventana.
      const target = /** @type {HTMLElement | null} */ (event.target);
      // Las teclas de un dock que está dentro de un panel son de ese dock.
      if (!binding || target?.closest?.('.dock-root') !== root) return;

      const [name, side] = binding;
      const at = anchorOf(target, root);
      const handled =
        name === 'focusNext' || name === 'focusPrevious'
          ? cycle(name === 'focusNext' ? 1 : -1)
          : at !== undefined && run(name, side, at, target);
      if (handled) event.preventDefault();
    };
    // En cada raíz: las teclas de una ventana que está en otro documento no
    // llegan a la del dock.
    const listening = context.decorateRoots((root) => {
      const listener = (/** @type {KeyboardEvent} */ event) => onKeyDown(event, root);
      roots.add(root);
      root.addEventListener('keydown', listener);
      return {
        dispose: () => {
          roots.delete(root);
          root.removeEventListener('keydown', listener);
        },
      };
    });

    return {
      dispose: () => {
        listening.dispose();
        decoration.dispose();
      },
    };
  };
}
