/** @typedef {import('@chinampa/core').GroupNode} GroupNode */
/** @typedef {import('@chinampa/core').PanelState} PanelState */

/**
 * Sitio del DOM del dock en el que React pinta el contenido de un panel.
 *
 * @typedef {Object} PanelMount
 * @property {'panel'} kind
 * @property {number} key No se repite en el mismo almacén.
 * @property {string} name Nombre con el que se registró el componente.
 * @property {HTMLElement} element Elemento que el dock coloca y en el que
 *   React pinta.
 * @property {PanelState} panel
 * @property {boolean} visible
 * @property {Document} ownerDocument Documento en el que está `element`:
 *   cambia si el panel sale a una ventana popout o vuelve de ella.
 * @property {SizeStore} size Tamaño del panel. Es el mismo objeto mientras el
 *   sitio exista: cambiarlo no cambia la lista de sitios.
 */

/**
 * @typedef {Object} PanelSize
 * @property {number} width En píxeles. Es 0 mientras el panel no se ha visto.
 * @property {number} height
 */

/**
 * Sitio del DOM del dock en el que React pinta la cabecera de un grupo.
 *
 * @typedef {Object} HeaderMount
 * @property {'header'} kind
 * @property {number} key
 * @property {string} name
 * @property {HTMLElement} element
 * @property {GroupNode} group
 */

/** @typedef {PanelMount | HeaderMount} Mount */

/**
 * Lo mismo que `Omit<T, 'key'>`, pero aplicado a cada miembro de una unión.
 *
 * @template T
 * @typedef {T extends unknown ? Omit<T, 'key'> : never} WithoutKey
 */

/** @type {readonly Mount[]} */
const NO_MOUNTS = Object.freeze([]);

/** @type {PanelSize} */
export const NO_SIZE = Object.freeze({ width: 0, height: 0 });

/**
 * Tamaño de un panel, para el componente que lo pida con `usePanelSize`.
 *
 * Va aparte de la lista de sitios: un panel cambia de tamaño con cada
 * movimiento de un sash, y así solo se vuelve a pintar quien lo lee.
 */
export class SizeStore {
  /** @type {PanelSize} */
  #size = NO_SIZE;
  /** @type {Set<() => void>} */
  #listeners = new Set();

  /**
   * @param {() => void} listener
   * @returns {() => void} Retira el listener.
   */
  subscribe = (listener) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** @returns {PanelSize} El mismo objeto mientras el tamaño no cambie. */
  get = () => this.#size;

  /**
   * @param {number} width
   * @param {number} height
   */
  set(width, height) {
    if (width === this.#size.width && height === this.#size.height) return;

    this.#size = Object.freeze({ width, height });
    for (const listener of [...this.#listeners]) listener();
  }
}

/**
 * Lo que el dock tiene montado y React tiene que pintar.
 *
 * El dock crea y retira sus renderers mientras pinta, fuera de React. Cada
 * renderer del adaptador solo apunta aquí su sitio, y `<Dock>` lee la lista
 * con `useSyncExternalStore` y pinta un portal en cada uno. La lista y sus
 * elementos son inmutables: lo que no cambia conserva su identidad, y React
 * no vuelve a pintarlo.
 */
export class MountStore {
  /** @type {readonly Mount[]} */
  #mounts = NO_MOUNTS;
  /** @type {Set<() => void>} */
  #listeners = new Set();
  #nextKey = 1;

  /**
   * @param {() => void} listener
   * @returns {() => void} Retira el listener.
   */
  subscribe = (listener) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** @returns {readonly Mount[]} */
  getSnapshot = () => this.#mounts;

  /**
   * @param {WithoutKey<Mount>} mount
   * @returns {number} Clave con la que cambiarlo o retirarlo.
   */
  add(mount) {
    const key = this.#nextKey++;
    this.#set([...this.#mounts, /** @type {Mount} */ ({ ...mount, key })]);
    return key;
  }

  /**
   * Cambia propiedades de un sitio. Si ya se retiró, no hace nada.
   *
   * @param {number} key
   * @param {Partial<PanelMount> | Partial<HeaderMount>} changes
   */
  update(key, changes) {
    let found = false;
    const mounts = this.#mounts.map((mount) => {
      if (mount.key !== key) return mount;
      found = true;
      return /** @type {Mount} */ ({ ...mount, ...changes });
    });
    if (found) this.#set(mounts);
  }

  /** @param {number} key */
  remove(key) {
    const mounts = this.#mounts.filter((mount) => mount.key !== key);
    if (mounts.length !== this.#mounts.length) this.#set(mounts);
  }

  /** @param {readonly Mount[]} mounts */
  #set(mounts) {
    this.#mounts = mounts.length === 0 ? NO_MOUNTS : mounts;
    for (const listener of [...this.#listeners]) listener();
  }
}
