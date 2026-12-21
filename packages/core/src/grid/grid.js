import { Emitter } from '../lifecycle/emitter.js';
import { findGroup, indexLayout } from '../model/layout.js';
import { Sash } from '../splitview/sash.js';
import { moveSash, sashRange } from '../splitview/sizing.js';
import { computeLayout, createMeasure } from './geometry.js';

/** @typedef {import('../lifecycle/disposable.js').Disposable} Disposable */
/**
 * @template T
 * @typedef {import('../lifecycle/emitter.js').Subscribe<T>} Subscribe
 */
/** @typedef {import('../model/layout-model.js').LayoutModel} LayoutModel */
/** @typedef {import('../model/layout.js').BranchNode} BranchNode */
/** @typedef {import('../model/layout.js').GroupNode} GroupNode */
/** @typedef {import('../model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('../model/layout.js').LayoutState} LayoutState */
/** @typedef {import('../model/layout.js').Orientation} Orientation */
/** @typedef {import('./geometry.js').GridLayout} GridLayout */
/** @typedef {import('./geometry.js').SashLayout} SashLayout */

/**
 * Lo que el grid necesita de la vista de un grupo.
 *
 * Los límites de tamaño se leen en cada cálculo, así que pueden ser getters
 * cuyo valor cambie con el tiempo.
 *
 * @typedef {Object} GridGroupView
 * @property {HTMLElement} element Ocupa todo el hueco del grupo. El grid lo
 *   coloca una vez y no vuelve a cambiarlo de padre.
 * @property {number} [minimumWidth] En píxeles enteros. Por defecto, 0.
 * @property {number} [maximumWidth] Por defecto, `Infinity`.
 * @property {number} [minimumHeight] Por defecto, 0.
 * @property {number} [maximumHeight] Por defecto, `Infinity`.
 * @property {(group: GroupNode) => void} [update] Se llama cuando cambian los
 *   paneles del grupo o el que está a la vista.
 * @property {(width: number, height: number) => void} [layout] Se llama
 *   cuando cambia el tamaño del hueco.
 * @property {() => void} [dispose] Se llama cuando el grupo desaparece.
 */

/**
 * Lo que el grid usa del modelo: su estado, sus comandos y el aviso de que ha
 * cambiado. Un `LayoutModel` lo cumple.
 *
 * @typedef {Pick<LayoutModel, 'state' | 'dispatch' | 'onDidChange'> & Partial<Pick<LayoutModel, 'createGesture'>>} GridModel
 */

/**
 * @typedef {Object} GridOptions
 * @property {GridModel} model Layout que el grid refleja.
 * @property {(group: GroupNode) => GridGroupView} createGroupView Crea la
 *   vista de un grupo. Se llama una vez por grupo, cuando aparece.
 * @property {(state: LayoutState) => LayoutNode | null} [getRoot] Árbol que
 *   pinta el grid. Por defecto, el principal (`state.root`); sirve para
 *   pintar el de una ventana.
 * @property {(state: LayoutState) => string | null} [getMaximized] Grupo
 *   maximizado que cuenta para este grid. Por defecto, el del estado; sirve
 *   para que lo que se pinta en otro sitio no se oculte con él.
 * @property {boolean} [locked] Si es `true`, los sashes no se pueden
 *   arrastrar.
 * @property {string} [sashLabel] Nombre de los sashes para un lector de
 *   pantalla.
 */

/**
 * Lo que el grid acaba de pintar.
 *
 * @typedef {Object} GridRender
 * @property {LayoutState} state Estado que se ha pintado.
 * @property {GridLayout | null} layout Rectángulo de cada grupo y posición de
 *   cada sash. Es `null` mientras no se haya llamado a `layout` y cuando el
 *   árbol que pinta el grid está vacío. Con un grupo maximizado solo tiene
 *   ese grupo, si es de este árbol.
 * @property {number} width Tamaño del grid. Es 0 mientras no se haya llamado
 *   a `layout`.
 * @property {number} height
 */

/**
 * @typedef {Object} Cell
 * @property {GroupNode} group Nodo con el que se pintó por última vez.
 * @property {GridGroupView} view
 * @property {HTMLElement} element Envoltorio que posiciona la vista.
 * @property {number} width Último tamaño comunicado a `view.layout`.
 * @property {number} height
 */

/**
 * @typedef {Object} SashEntry
 * @property {Sash} sash
 * @property {SashLayout} item Geometría del sash en el último render.
 */

/**
 * @typedef {Object} SashDrag
 * @property {string} key
 * @property {number[]} sizes Reparto de la rama al empezar.
 * @property {string} children Ids de los hijos de la rama al empezar.
 * @property {number | undefined} gesture Gesto con el que se despachan sus
 *   comandos: todo el arrastre es un solo paso.
 */

/** @param {BranchNode} branch */
const childIds = (branch) => branch.children.map((child) => child.id).join(' ');

/**
 * Pinta un `LayoutModel` en dos dimensiones: da a cada grupo su hueco y pone
 * un sash arrastrable en cada frontera.
 *
 * Todas las vistas de grupo son hijas directas del grid y se colocan con
 * coordenadas. Cambiar el layout mueve esas coordenadas, pero nunca cambia
 * una vista de padre en el DOM, así que su contenido (un iframe, un vídeo)
 * no se recarga.
 *
 * El grid no guarda tamaños: los calcula a partir de los pesos del modelo. Al
 * arrastrar un sash despacha `setSizes`, y es el modelo quien cambia.
 *
 * Todos sus sashes son una sola parada del tabulador: con el foco en uno,
 * AvPág y RePág lo pasan al siguiente y al anterior, en el orden en que se
 * leen. En un mosaico de 4 × 4 son quince sashes, y serían quince paradas.
 *
 * Si el modelo tiene un grupo maximizado, el grid le da todo su sitio y
 * oculta los demás, sin quitarlos: al restaurarlo, cada uno sigue donde
 * estaba. Con `getMaximized`, quien lo crea decide si ese grupo cuenta aquí.
 */
export class Grid {
  /**
   * Elemento raíz, hijo del contenedor recibido.
   *
   * @readonly
   * @type {HTMLElement}
   */
  element;

  /** @type {GridModel} */
  #model;
  /** @type {(group: GroupNode) => GridGroupView} */
  #createGroupView;
  /** @type {(state: LayoutState) => LayoutNode | null} */
  #getRoot;
  /** @type {(state: LayoutState) => string | null} */
  #getMaximized;
  /** @type {string | undefined} */
  #sashLabel;
  #locked = false;
  /** Id de grupo → su celda. @type {Map<string, Cell>} */
  #cells = new Map();
  /** Clave del sash → sash. @type {Map<string, SashEntry>} */
  #sashes = new Map();
  #width = 0;
  #height = 0;
  #laidOut = false;
  /** @type {SashDrag | null} */
  #drag = null;
  /** Clave del sash en el que para el tabulador. @type {string | undefined} */
  #stop;
  #rendering = false;
  /** Hay un cambio pendiente de pintar que llegó a mitad de un render. */
  #stale = false;
  #disposed = false;
  /** @type {Disposable} */
  #subscription;
  /** @type {Emitter<GridRender>} */
  #onDidRender = new Emitter();

  /**
   * Se emite después de cada pintado: al cambiar el modelo, el tamaño del
   * grid o el bloqueo. Sirve para colocar otros elementos sobre los huecos
   * de los grupos.
   *
   * @type {Subscribe<GridRender>}
   */
  onDidRender = this.#onDidRender.on;

  /**
   * @param {HTMLElement} container
   * @param {GridOptions} options
   */
  constructor(container, options) {
    this.#model = options.model;
    this.#createGroupView = options.createGroupView;
    this.#getRoot = options.getRoot ?? ((state) => state.root);
    this.#getMaximized = options.getMaximized ?? ((state) => state.maximizedGroupId);
    this.#sashLabel = options.sashLabel;

    this.element = container.ownerDocument.createElement('div');
    this.element.className = 'dock-grid';
    container.appendChild(this.element);

    this.#subscription = this.#model.onDidChange(() => this.#render());
    this.locked = options.locked ?? false;
  }

  get locked() {
    return this.#locked;
  }

  /** Bloquea o desbloquea el arrastre de todos los sashes. */
  set locked(value) {
    this.#locked = value;
    this.element.classList.toggle('dock-grid-locked', value);
    this.#endDrag();
    this.#render();
  }

  /**
   * Ajusta el grid a su contenedor. Hay que llamarlo cuando el contenedor
   * cambia de tamaño; los grupos mantienen sus proporciones y el modelo no
   * cambia.
   *
   * @param {number} width
   * @param {number} height
   */
  layout(width, height) {
    // El reparto con el que empezó un arrastre no vale para otro tamaño.
    if (width !== this.#width || height !== this.#height) this.#endDrag();

    this.#width = width;
    this.#height = height;
    this.#laidOut = true;
    this.#render();
  }

  /**
   * Vuelve a pintar. Hay que llamarlo cuando cambia algo que el grid no ve
   * por sí mismo, como lo que devuelve `getMaximized`.
   */
  refresh() {
    this.#render();
  }

  /**
   * Geometría que tendría `state` con el tamaño actual del grid, sin
   * pintarlo. Sirve para enseñar dónde quedaría algo antes de moverlo.
   *
   * Un grupo que aún no tiene vista se calcula sin límites de tamaño.
   *
   * @param {LayoutState} state
   * @returns {GridLayout | null} `null` mientras no se haya llamado a
   *   `layout` y cuando el árbol de este grid está vacío en `state`.
   */
  layoutOf(state) {
    const root = this.#getRoot(state);
    if (!this.#laidOut || !root) return null;

    const maximizedGroupId = this.#getMaximized(state);
    if (maximizedGroupId === null) return computeLayout(root, this.#width, this.#height, this.#limitsOf);

    // Con un grupo maximizado solo se pinta él, si es de este árbol, y ocupa
    // todo el grid. Los demás se quedan sin hueco, y no hay sashes.
    /** @type {GridLayout} */
    const layout = { groups: new Map(), branches: [], sashes: [] };
    if (indexLayout(root).nodes.has(maximizedGroupId)) {
      layout.groups.set(maximizedGroupId, { x: 0, y: 0, width: this.#width, height: this.#height });
    }
    return layout;
  }

  /**
   * Tamaño por debajo del cual los grupos ya no caben: sale de sus mínimos y
   * de cómo los reparte el árbol.
   *
   * @returns {{ width: number, height: number }}
   */
  get minimumSize() {
    return this.#sizeOf('min');
  }

  /**
   * Tamaño por encima del cual a los grupos les sobra sitio: sale de sus
   * máximos. Es `Infinity` en el eje en el que alguno no lo tiene.
   *
   * @returns {{ width: number, height: number }}
   */
  get maximumSize() {
    return this.#sizeOf('max');
  }

  /** @param {'min' | 'max'} limit */
  #sizeOf(limit) {
    const root = this.#getRoot(this.#model.state);
    if (!root) return limit === 'min' ? { width: 0, height: 0 } : { width: Infinity, height: Infinity };

    const measure = createMeasure(this.#limitsOf);
    return { width: measure(root, 'horizontal')[limit], height: measure(root, 'vertical')[limit] };
  }

  /**
   * Límites de un grupo: los de su vista. Uno que aún no la tiene no limita.
   *
   * @param {GroupNode} group
   */
  #limitsOf = (group) => this.#cells.get(group.id)?.view ?? {};

  /** Quita el grid del DOM y destruye las vistas de los grupos. */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#subscription.dispose();
    this.#onDidRender.dispose();
    for (const { sash } of this.#sashes.values()) sash.dispose();
    this.#sashes.clear();
    for (const cell of this.#cells.values()) cell.view.dispose?.();
    this.#cells.clear();
    this.element.remove();
  }

  #render() {
    if (this.#disposed) return;
    // Una vista puede despachar un comando desde `update` o `layout`. Ese
    // cambio se pinta al terminar el render en curso, no en medio.
    if (this.#rendering) {
      this.#stale = true;
      return;
    }

    this.#rendering = true;
    try {
      do {
        this.#stale = false;
        this.#renderOnce();
      } while (this.#stale);
    } finally {
      this.#rendering = false;
    }
  }

  #renderOnce() {
    // Todo el render usa el mismo estado, aunque una vista despache un
    // comando a mitad: ese cambio se pinta en el render siguiente.
    const { state } = this.#model;
    this.#syncCells(state);

    const layout = this.layoutOf(state);
    if (this.#laidOut) {
      this.#placeCells(layout);
      this.#syncSashes(layout);
    }
    this.#onDidRender.emit({ state, layout, width: this.#width, height: this.#height });
  }

  /**
   * Crea, actualiza o retira celdas hasta tener una por grupo del estado.
   *
   * @param {LayoutState} state
   */
  #syncCells(state) {
    const alive = new Set();
    const root = this.#getRoot(state);
    const maximized = this.#getMaximized(state);

    for (const group of root ? indexLayout(root).groups : []) {
      alive.add(group.id);

      let cell = this.#cells.get(group.id);
      if (!cell) {
        cell = this.#createCell(group);
        this.#cells.set(group.id, cell);
      } else if (cell.group !== group) {
        cell.group = group;
        cell.view.update?.(group);
      }
      cell.element.classList.toggle('dock-grid-cell-active', group.id === state.activeGroupId);
      cell.element.classList.toggle('dock-grid-cell-maximized', group.id === maximized);
    }

    for (const [id, cell] of this.#cells) {
      if (alive.has(id)) continue;
      this.#cells.delete(id);
      cell.element.remove();
      cell.view.dispose?.();
    }
  }

  /**
   * @param {GroupNode} group
   * @returns {Cell}
   */
  #createCell(group) {
    const view = this.#createGroupView(group);
    const groupId = group.id;

    const element = this.element.ownerDocument.createElement('div');
    element.className = 'dock-grid-cell';
    element.dataset.groupId = groupId;
    element.appendChild(view.element);

    const activate = () => {
      if (findGroup(this.#model.state, groupId)) this.#model.dispatch({ type: 'setActiveGroup', groupId });
    };
    // En fase de captura, para enterarse aunque el contenido detenga el evento.
    element.addEventListener('pointerdown', activate, true);
    element.addEventListener('focusin', activate);

    this.element.appendChild(element);
    return { group, view, element, width: -1, height: -1 };
  }

  /** @param {GridLayout | null} layout */
  #placeCells(layout) {
    for (const [id, cell] of this.#cells) {
      const rect = layout?.groups.get(id);
      // Sin hueco se queda lo que tapa el grupo maximizado. Se oculta sin
      // quitarlo del layout de la página, para no perder sus medidas.
      cell.element.classList.toggle('dock-grid-cell-hidden', layout !== null && !rect);
      if (!rect) continue;

      const { style } = cell.element;
      style.left = `${rect.x}px`;
      style.top = `${rect.y}px`;
      style.width = `${rect.width}px`;
      style.height = `${rect.height}px`;

      if (cell.width !== rect.width || cell.height !== rect.height) {
        cell.width = rect.width;
        cell.height = rect.height;
        cell.view.layout?.(rect.width, rect.height);
      }
    }
  }

  /**
   * Crea, coloca o retira sashes hasta tener uno por frontera.
   *
   * @param {GridLayout | null} layout
   */
  #syncSashes(layout) {
    const alive = new Set();

    for (const item of layout?.sashes ?? []) {
      alive.add(item.key);
      const { branch, sizes, limits } = item.layout;
      const horizontal = branch.orientation === 'horizontal';

      let entry = this.#sashes.get(item.key);
      // Un layout cargado puede traer la misma rama con otra orientación.
      if (entry && entry.item.layout.branch.orientation !== branch.orientation) {
        entry.sash.dispose();
        entry = undefined;
      }
      if (!entry) {
        entry = { sash: this.#createSash(item.key, branch.orientation), item };
        this.#sashes.set(item.key, entry);
        this.element.appendChild(entry.sash.element);
      }
      entry.item = item;

      const { style } = entry.sash.element;
      style.left = `${item.x}px`;
      style.top = `${item.y}px`;
      if (horizontal) {
        style.height = `${item.length}px`;
      } else {
        style.width = `${item.length}px`;
      }
      entry.sash.setRange(sashRange(sizes, limits, item.index), !this.#locked);
    }

    for (const [key, entry] of this.#sashes) {
      if (alive.has(key)) continue;
      this.#sashes.delete(key);
      entry.sash.dispose();
    }

    this.#markStop();

    // Si la rama del sash que se arrastra ya no tiene los mismos hijos, el
    // reparto con el que empezó el arrastre no sirve.
    const drag = this.#drag;
    const dragged = drag && this.#sashes.get(drag.key);
    if (drag && dragged && childIds(dragged.item.layout.branch) !== drag.children) {
      dragged.sash.cancel();
    }
  }

  /**
   * Sashes que se pueden mover, en el orden en que se leen: de arriba abajo
   * y de izquierda a derecha.
   *
   * @returns {[key: string, entry: SashEntry][]}
   */
  #usableSashes() {
    return [...this.#sashes]
      .filter(([, { sash }]) => sash.usable)
      .sort(([, { item: a }], [, { item: b }]) => a.y - b.y || a.x - b.x);
  }

  /**
   * Deja el tabulador en un solo sash: el último al que se llevó el foco o,
   * si ya no se puede mover, el primero.
   *
   * @param {string} [key] Sash al que pasa la parada.
   * @returns {Sash | undefined} El que la tiene.
   */
  #markStop(key = this.#stop) {
    const usable = this.#usableSashes();
    const stop = usable.find(([id]) => id === key) ?? usable[0];
    this.#stop = stop?.[0];
    for (const [id, { sash }] of this.#sashes) sash.tabStop = id === this.#stop;
    return stop?.[1].sash;
  }

  /**
   * @param {string} key
   * @param {Orientation} orientation
   */
  #createSash(key, orientation) {
    return new Sash(this.element.ownerDocument, {
      orientation,
      label: this.#sashLabel,
      onDragStart: () => {
        const entry = this.#sashes.get(key);
        if (!entry || this.#drag || this.#locked) return false;

        const { branch, sizes } = entry.item.layout;
        this.#drag = { key, sizes: [...sizes], children: childIds(branch), gesture: this.#model.createGesture?.() };
        return true;
      },
      onDrag: (delta) => {
        const drag = this.#drag;
        const entry = this.#sashes.get(key);
        if (!drag || !entry) return;

        const { branch, sizes: current, limits } = entry.item.layout;
        const sizes = moveSash(drag.sizes, limits, entry.item.index, delta);
        if (sizes.every((size, index) => size === current[index])) return;

        // El modelo cambia y, al avisar, este grid se vuelve a pintar.
        this.#model.dispatch({ type: 'setSizes', branchId: branch.id, sizes }, drag.gesture);
      },
      onDragEnd: () => {
        this.#drag = null;
      },
      onStep: (step) => {
        const usable = this.#usableSashes();
        const index = usable.findIndex(([id]) => id === key);
        const next = usable[(index + step + usable.length) % usable.length];
        this.#markStop(next?.[0])?.element.focus();
      },
    });
  }

  /** Termina el arrastre en curso, si lo hay. */
  #endDrag() {
    const drag = this.#drag;
    if (drag) this.#sashes.get(drag.key)?.sash.cancel();
  }
}
