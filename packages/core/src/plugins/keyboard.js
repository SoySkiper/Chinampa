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
 * @property {string | null} content Lleva el foco a la parada siguiente del
 *   dock, en el orden en que se lee: de la cabecera de un grupo a su
 *   contenido, y de ahí al grupo siguiente. `Tab`.
 * @property {string | null} header A la parada anterior: del contenido a su
 *   cabecera, y de ahí al grupo anterior. `Shift+Tab`.
 * @property {string | null} move Con una flecha, mueve el panel hacia ese
 *   lado. `Shift`.
 * @property {string | null} split Con una flecha, saca el panel a un hueco
 *   nuevo a ese lado de su grupo. `Ctrl+Shift`.
 * @property {string | null} moveGroup Con una flecha, mueve el grupo entero
 *   hacia ese lado: al otro lado de su vecino o, si no lo tiene, al borde del
 *   layout. `Ctrl+Alt`.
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
 * @property {string | null} closeWindow Cierra la ventana en la que está el
 *   panel, con todo lo que tiene. `Alt+Delete`.
 * @property {string | null} popout Saca el panel a una ventana popout o, si
 *   ya está en una, lo deja flotando sobre el layout. `Ctrl+Alt+Enter`.
 */

/**
 * Lo que el plugin le dice a un lector de pantalla después de un atajo. En
 * cada texto, `{panel}` es el título del panel; en `moved`, además, `{tab}` y
 * `{tabs}` son su sitio entre las pestañas de su grupo, y `{group}` y
 * `{groups}`, el de su grupo entre los del dock. Con un texto vacío, eso no
 * se anuncia.
 *
 * @typedef {Object} KeyboardLabels
 * @property {string} moved El panel, o su grupo, ha cambiado de sitio. Por
 *   defecto, `{panel}: pestaña {tab} de {tabs}, grupo {group} de {groups}`.
 * @property {string} maximized Su grupo está maximizado. `{panel}: maximizado`.
 * @property {string} restored Ha vuelto a su sitio. `{panel}: restaurado`.
 * @property {string} floating Ha salido a una ventana. `{panel}: en una ventana`.
 * @property {string} popout Ha salido a una ventana popout.
 *   `{panel}: en otra ventana`.
 * @property {string} docked Ha vuelto al layout. `{panel}: en el layout`.
 * @property {string} closed Se ha cerrado su ventana. `Ventana cerrada`.
 */

/**
 * Tecla que el contenido de un panel reenvía por el bus, con el tema
 * `KEY_TOPIC`, porque el dock no la oye: es lo que pasa dentro de un iframe.
 *
 * @typedef {Object} ForwardedKey
 * @property {string} panelId Panel desde el que llega.
 * @property {string} key La de `KeyboardEvent.key`.
 * @property {boolean} [ctrlKey]
 * @property {boolean} [altKey]
 * @property {boolean} [shiftKey]
 * @property {boolean} [metaKey]
 */

/**
 * @typedef {Object} KeyboardOptions
 * @property {Partial<KeyboardKeys>} [keys] Atajos que cambian o, con `null`,
 *   que se quitan. Los demás se quedan como están.
 * @property {Partial<KeyboardLabels>} [labels] Textos que cambian. Los demás
 *   se quedan como están.
 */

/**
 * Tema del bus por el que el contenido de un panel reenvía una tecla
 * (`ForwardedKey`) que el dock no puede oír.
 */
export const KEY_TOPIC = 'keyboard:key';

/** @type {KeyboardKeys} */
const KEYS = {
  focusNext: 'F6',
  focusPrevious: 'Shift+F6',
  content: 'Tab',
  header: 'Shift+Tab',
  move: 'Shift',
  split: 'Ctrl+Shift',
  moveGroup: 'Ctrl+Alt',
  moveWindow: 'Alt',
  resizeWindow: 'Alt+Shift',
  maximize: 'Shift+Enter',
  restore: 'Escape',
  float: 'Alt+Enter',
  closeWindow: 'Alt+Delete',
  popout: 'Ctrl+Alt+Enter',
};

/** @type {KeyboardLabels} */
const LABELS = {
  moved: '{panel}: pestaña {tab} de {tabs}, grupo {group} de {groups}',
  maximized: '{panel}: maximizado',
  restored: '{panel}: restaurado',
  floating: '{panel}: en una ventana',
  popout: '{panel}: en otra ventana',
  docked: '{panel}: en el layout',
  closed: 'Ventana cerrada',
};

/** Atajos que llevan flecha. */
const WITH_ARROW = ['move', 'split', 'moveGroup', 'moveWindow', 'resizeWindow'];

/** @type {Readonly<Record<string, Side>>} */
const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

/** Atajos que, sobre un panel, siguen siendo del navegador si no hacen nada. */
const PASSED = ['focusNext', 'focusPrevious', 'content', 'header', 'restore'];

/** Píxeles que se mueve o crece una ventana con cada pulsación. */
const STEP = 16;

/** Donde se escribe: ahí las teclas son del texto. */
const EDITABLE = 'input, select, textarea, [contenteditable]';

/** Lo que puede ser una parada del tabulador. */
const TABBABLE = 'a[href], button, input, select, textarea, iframe, [tabindex], [contenteditable]';

/** Lo que no se ve: tapado por el grupo maximizado. */
const HIDDEN = '.dock-grid-cell-hidden, .dock-window-hidden';

/**
 * Paradas del tabulador que hay dentro de un elemento, en el orden del DOM.
 *
 * @param {Element} element
 * @returns {HTMLElement[]}
 */
const tabbables = (element) =>
  /** @type {(HTMLElement & { disabled?: boolean })[]} */ ([...element.querySelectorAll(TABBABLE)]).filter(
    (item) => item.tabIndex >= 0 && !item.disabled && !item.closest('[hidden], [inert]'),
  );

/**
 * Tramo del recorrido del tabulador por una raíz: la cabecera de un grupo, el
 * contenido que tiene a la vista o los sashes.
 *
 * @typedef {Object} Zone
 * @property {HTMLElement | null} element El que lo contiene. Los sashes no
 *   tienen uno.
 * @property {HTMLElement[]} items Sus paradas.
 * @property {boolean} [content] Es el contenido de un panel: dentro de él, el
 *   tabulador es del navegador.
 */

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
 * - `Tab` y `Mayús+Tab` recorren el dock en el orden en que se lee, y no en
 *   el del DOM: la cabecera de un grupo, su contenido, el grupo siguiente y,
 *   al final, los sashes. Dentro del contenido de un panel, el tabulador es
 *   del navegador hasta su última parada.
 *
 * Con el foco en una pestaña, o en el contenido de un panel (en el envoltorio,
 * no en lo que haya dentro, que tiene sus propias teclas):
 *
 * - `Mayús+flecha` mueve el panel hacia ese lado: dentro de su tira de
 *   pestañas, al grupo vecino o, si no hay vecino, a un hueco nuevo. Con un
 *   grupo que intercambia en lugar de apilar, cambia de sitio con él.
 * - `Ctrl+Mayús+flecha` lo saca a un hueco nuevo a ese lado de su grupo.
 * - `Ctrl+Alt+flecha` mueve su grupo entero: al otro lado del vecino o, si no
 *   lo tiene, al borde del layout o de su ventana.
 * - `Mayús+Enter` maximiza su grupo o lo devuelve a su sitio, y `Escape` lo
 *   devuelve.
 * - `Alt+Enter` lo saca a una ventana o, si ya está en una, lo devuelve al
 *   layout. `Alt+flecha` mueve esa ventana, `Alt+Mayús+flecha` le cambia el
 *   tamaño y `Alt+Supr` la cierra.
 * - `Ctrl+Alt+Enter` lo saca a una ventana popout, si está el plugin que las
 *   abre, o, si ya está en una, lo deja flotando sobre el layout.
 *
 * Mover respeta lo mismo que arrastrar: la opción `canDrop` del dock, y nada
 * se mueve con `dragAndDrop` en `false`. Con `locked` no cambia el tamaño de
 * las ventanas. Después de cada atajo, el foco sigue al panel, y lo que ha
 * pasado se le dice a un lector de pantalla (`labels`).
 *
 * Con el foco en uno de esos sitios, el plugin se queda esos atajos aunque no
 * tengan nada que hacer: `Alt+←` no hace una cosa en un panel que está en una
 * ventana y otra, la del navegador, en uno que no.
 *
 * Las teclas de dentro de un iframe no llegan al dock. Su contenido puede
 * reenviarlas por el bus (`KEY_TOPIC`), y valen como si el foco estuviera en
 * el envoltorio de su panel.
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

  const labels = { ...LABELS, ...options.labels };
  /** Si recorre el dock con el tabulador. */
  const tabs = [...bindings.values()].some(([name]) => name === 'content' || name === 'header');

  return (context) => {
    const { dock } = context;

    /**
     * Raíces en las que pinta el dock, la suya y las de las ventanas que se
     * pintan fuera, con lo que el plugin pone en cada una: la región que lee
     * un lector de pantalla y los dos guardas del tabulador, al principio y
     * al final.
     *
     * @type {Map<HTMLElement, { live: HTMLElement, guards: HTMLElement[] }>}
     */
    const roots = new Map();
    /** El foco pasa por un guarda de camino afuera: no lo devuelve al dock. */
    let leaving = false;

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
      for (const root of roots.keys()) {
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
     * Le dice a un lector de pantalla lo que acaba de pasar con un panel.
     *
     * @param {keyof KeyboardLabels} what
     * @param {string} [panelId]
     */
    const say = (what, panelId) => {
      const at = dock.findPanel(panelId ?? '');
      const { groups } = dock;
      /** @type {Record<string, string | number>} */
      const values = at
        ? {
            panel: at.panel.title ?? at.panel.id,
            tab: at.index + 1,
            tabs: at.group.panels.length,
            group: groups.findIndex((group) => group.id === at.group.id) + 1,
            groups: groups.length,
          }
        : {};
      const text = labels[what].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
      // En todas: el lector lee la de la ventana que tiene delante.
      for (const { live } of roots.values()) live.textContent = text;
    };

    /**
     * Elementos de una raíz que encajan con `selector` y están a la vista.
     * Solo de este dock: un panel puede tener otro dock dentro.
     *
     * @param {HTMLElement} root
     * @param {string} selector
     */
    const own = (root, selector) =>
      /** @type {HTMLElement[]} */ ([...root.querySelectorAll(selector)]).filter(
        (item) => item.closest('.dock-root') === root && !item.closest(HIDDEN),
      );

    /**
     * Recorrido del tabulador por una raíz, en el orden en que se lee: de
     * cada grupo, su cabecera y su contenido, y después los sashes. El orden
     * del DOM es otro: el de creación de los grupos, y el contenido de todos
     * va en una capa aparte.
     *
     * @param {HTMLElement} root
     * @returns {Zone[]}
     */
    const zonesOf = (root) => {
      /** @type {Zone[]} */
      const zones = [];
      const cells = own(root, '.dock-grid-cell');
      for (const group of dock.groups) {
        const cell = cells.find((item) => item.dataset.groupId === group.id);
        if (!cell) continue;

        const header = /** @type {HTMLElement | null} */ (cell.querySelector('.dock-group-header'));
        const items = header ? tabbables(header) : [];
        if (header && items.length > 0) zones.push({ element: header, items });
        const content = contentOf(group.activePanelId ?? '');
        if (content?.parentElement?.parentElement === root) {
          zones.push({ element: content, items: tabbables(content), content: true });
        }
      }

      const sashes = own(root, '.dock-sash').filter((sash) => sash.tabIndex >= 0);
      if (sashes.length > 0) zones.push({ element: null, items: sashes });
      return zones;
    };

    /**
     * Lleva el foco a un tramo, por el extremo por el que se llega.
     *
     * @param {Zone} zone
     * @param {boolean} forward
     */
    const enter = ({ element, items, content }, forward) =>
      // Al contenido se entra por su envoltorio: desde él valen los atajos.
      focus(content && forward ? (element ?? undefined) : ((forward ? items[0] : items.at(-1)) ?? element ?? undefined));

    /**
     * Lleva el foco a la parada siguiente o a la anterior de `target`.
     *
     * @param {HTMLElement} target Elemento que tiene el foco.
     * @param {HTMLElement} root Raíz en la que está.
     * @param {boolean} forward
     * @param {boolean} edge El foco está en el borde de su tramo, lo sepa o
     *   no el dock: es lo que dice una tecla que llega de dentro de un iframe.
     * @returns {boolean} `false` si la tecla sigue siendo del navegador.
     */
    const step = (target, root, forward, edge) => {
      const zones = zonesOf(root);
      const index = zones.findIndex(({ element, items }) => (element ? element.contains(target) : items.includes(target)));
      if (index < 0) return false;

      const { element, items, content } = zones[index];
      let at = items.indexOf(target);
      if (edge) {
        // Sale de su tramo sin más.
      } else if (content) {
        // Dentro del contenido manda el navegador, hasta su última parada.
        const last = target === element ? items.length === 0 || !forward : at === (forward ? items.length - 1 : 0);
        if (!last) return false;
      } else {
        // Una pestaña que no es la parada de su tira cuenta como la que lo es.
        if (at < 0) at = items.findIndex((item) => item.parentElement === target.parentElement);
        const next = at < 0 && !forward ? undefined : items[at + (forward ? 1 : -1)];
        if (next) return focus(next);
      }

      const next = zones[index + (forward ? 1 : -1)];
      if (next) return enter(next, forward);

      // No queda nada: el foco sale del dock. Desde el guarda de ese extremo,
      // el navegador sigue con lo que haya fuera.
      const guard = roots.get(root)?.guards[forward ? 1 : 0];
      if (guard) {
        if (forward) root.append(guard);
        else root.prepend(guard);
        leaving = true;
        guard.focus();
        leaving = false;
      }
      return false;
    };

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
       * @param {keyof KeyboardLabels} [what] Lo que se anuncia.
       * @param {import('../index.js').DragSource} [source] Lo que se mueve,
       *   si no es el panel.
       */
      const drop = (destination, what = 'moved', source = { panelId: panel.id }) => {
        const command = context.resolveDrop(source, destination);
        if (!command) return false;

        dock.model.dispatch(command);
        focusPanel(panel.id);
        say(what, panel.id);
        return true;
      };

      if (name === 'restore') {
        if (!dock.maximizedGroup) return false;
        dock.restoreGroup();
        say('restored', panel.id);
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
        say(dock.maximizedGroup ? 'maximized' : 'restored', panel.id);
        return true;
      }
      if (name === 'float') {
        return owner ? drop({ position: 'right' }, 'docked') : drop({ position: 'window' }, 'floating');
      }
      if (name === 'popout') {
        return owner?.popout
          ? drop({ position: 'window', popout: false }, 'floating')
          : drop({ position: 'window', popout: true }, 'popout');
      }
      if (name === 'closeWindow') {
        if (!owner) return false;
        dock.removeWindow(owner.id);
        focusPanel(dock.activePanel?.id ?? '');
        say('closed');
        return true;
      }
      if (!side) return false;

      const horizontal = side === 'left' || side === 'right';
      if (name === 'split') return group.panels.length > 1 && drop({ groupId: group.id, position: side });
      if (name === 'moveGroup') {
        const neighbor = neighborOf(group, side);
        // Sin vecino, al borde de su árbol: el layout o su ventana.
        const destination = neighbor ? { groupId: neighbor.id, position: side } : { windowId: owner?.id, position: side };
        return drop(destination, 'moved', { groupId: group.id });
      }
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
     * Atajo de una tecla, si lo tiene.
     *
     * @param {Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> | ForwardedKey} event
     */
    const bindingOf = (event) =>
      bindings.get(
        comboOf([
          event.ctrlKey ? 'Ctrl' : '',
          event.altKey ? 'Alt' : '',
          event.shiftKey ? 'Shift' : '',
          event.metaKey ? 'Meta' : '',
          event.key,
        ]),
      );

    /**
     * @param {[name: string, side?: Side]} binding
     * @param {PanelLocation | undefined} at Panel sobre el que actúa, si lo hay.
     * @param {HTMLElement} target Elemento que tiene el foco.
     * @param {HTMLElement} root Raíz en la que está.
     * @param {boolean} [edge] La tecla llega de dentro de un contenido que el
     *   dock no ve.
     * @returns {boolean} `false` si el atajo no ha hecho nada.
     */
    const act = ([name, side], at, target, root, edge = false) => {
      if (name === 'focusNext' || name === 'focusPrevious') return cycle(name === 'focusNext' ? 1 : -1);
      if (name === 'content' || name === 'header') return step(target, root, name === 'content', edge);
      return at !== undefined && run(name, side, at, target);
    };

    /**
     * @param {KeyboardEvent} event
     * @param {HTMLElement} root Raíz en la que se ha oído.
     */
    const onKeyDown = (event, root) => {
      if (event.defaultPrevented) return;

      const binding = bindingOf(event);
      // No usa `instanceof`: el evento puede venir de otra ventana.
      const target = /** @type {HTMLElement | null} */ (event.target);
      // Las teclas de un dock que está dentro de un panel son de ese dock.
      if (!binding || target?.closest?.('.dock-root') !== root) return;

      const at = anchorOf(target, root);
      const handled = act(binding, at, target, root);
      // Sobre un panel, sus atajos son suyos aunque esta vez no hagan nada:
      // si no, la misma tecla sería a ratos del navegador.
      if (handled || (at && !PASSED.includes(binding[0]))) event.preventDefault();
    };

    // Las teclas que el dock no oye, como las de dentro de un iframe, valen
    // como si el foco estuviera en el envoltorio de su panel.
    const forwarded = dock.bus.on(KEY_TOPIC, (/** @type {ForwardedKey | undefined} */ message) => {
      const at = dock.findPanel(message?.panelId ?? '');
      const target = at && contentOf(at.panel.id);
      const root = /** @type {HTMLElement | null | undefined} */ (target?.closest('.dock-root'));
      const binding = message && bindingOf(message);
      if (target && root && binding) act(binding, at, target, root, true);
    });

    // En cada raíz: las teclas de una ventana que está en otro documento no
    // llegan a la del dock.
    const listening = context.decorateRoots((root) => {
      const { ownerDocument } = root;
      const listener = (/** @type {KeyboardEvent} */ event) => onKeyDown(event, root);

      const live = ownerDocument.createElement('div');
      live.className = 'dock-live';
      live.setAttribute('role', 'status');

      // Un guarda en cada extremo: el foco que entra en el dock desde fuera
      // cae en uno, y pasa al primer tramo del recorrido o al último.
      const guards = (tabs ? [true, false] : []).map((first) => {
        const guard = ownerDocument.createElement('div');
        guard.className = 'dock-focus-guard';
        guard.tabIndex = 0;
        guard.setAttribute('aria-hidden', 'true');
        guard.addEventListener('focus', () => {
          const zone = leaving ? undefined : zonesOf(root).at(first ? 0 : -1);
          if (zone) enter(zone, first);
        });
        return guard;
      });
      if (guards.length > 0) root.prepend(guards[0]);
      root.append(live, ...guards.slice(1));

      roots.set(root, { live, guards });
      root.addEventListener('keydown', listener);
      return {
        dispose: () => {
          roots.delete(root);
          root.removeEventListener('keydown', listener);
          live.remove();
          for (const guard of guards) guard.remove();
        },
      };
    });

    // Lo que el dock añade a una raíz va al final: los guardas vuelven a sus
    // extremos.
    const placing = dock.onDidLayoutChange(() => {
      for (const [root, { guards }] of roots) {
        if (guards.length > 0 && root.firstChild !== guards[0]) root.prepend(guards[0]);
        if (guards.length > 0 && root.lastChild !== guards[1]) root.append(guards[1]);
      }
    });

    return {
      dispose: () => {
        placing.dispose();
        forwarded.dispose();
        listening.dispose();
        decoration.dispose();
      },
    };
  };
}
