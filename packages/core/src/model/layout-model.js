import { Emitter } from '../lifecycle/emitter.js';
import { applyCommand } from './commands.js';
import { EMPTY_LAYOUT } from './layout.js';
import { deserializeLayout, serializeLayout } from './serialize.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./layout.js').LayoutState} LayoutState */
/** @typedef {import('./serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./serialize.js').SerializedLayout} SerializedLayout */

/**
 * @typedef {Object} LayoutChange
 * @property {LayoutState} state Estado después del comando.
 * @property {LayoutState} previous Estado anterior. Las partes del árbol que
 *   no han cambiado son los mismos objetos que en `state`.
 * @property {LayoutCommand} command Comando que produjo el cambio.
 */

/**
 * @typedef {Object} LayoutModelOptions
 * @property {LayoutInput} [layout] Layout inicial, guardado o escrito a mano.
 *   Sin él, el modelo empieza vacío.
 * @property {(error: unknown) => void} [onListenerError] Recibe los errores
 *   que lanzan los listeners de `onDidChange`. Por defecto se relanzan fuera
 *   de la emisión, como errores no capturados.
 */

/**
 * Guarda el estado del layout y avisa de cada cambio. No toca el DOM: la
 * vista se suscribe a `onDidChange` y refleja el estado.
 *
 * El estado solo cambia con `dispatch`.
 */
export class LayoutModel {
  /** @type {LayoutState} */
  #state;
  /** @type {Emitter<LayoutChange>} */
  #onDidChange;
  /** Cambios que aún no se han comunicado. @type {LayoutChange[]} */
  #pending = [];
  #notifying = false;

  /**
   * Se emite después de cada comando que cambia el estado. Un comando que no
   * cambia nada no emite.
   *
   * @type {import('../lifecycle/emitter.js').Subscribe<LayoutChange>}
   */
  onDidChange;

  /** @param {LayoutModelOptions} [options] */
  constructor(options = {}) {
    this.#state = options.layout === undefined ? EMPTY_LAYOUT : deserializeLayout(options.layout);
    this.#onDidChange = new Emitter({ onListenerError: options.onListenerError });
    this.onDidChange = this.#onDidChange.on;
  }

  /** Estado actual. Es inmutable: cada cambio lo sustituye por otro objeto. */
  get state() {
    return this.#state;
  }

  /**
   * Aplica un comando y, si cambia el estado, avisa a `onDidChange`.
   *
   * Lanza `LayoutError` si el comando no es válido; en ese caso el estado no
   * cambia.
   *
   * @param {LayoutCommand} command
   * @returns {LayoutState} El estado después del comando.
   */
  dispatch(command) {
    const previous = this.#state;
    const state = applyCommand(previous, command);
    if (state === previous) return state;

    this.#state = state;
    this.#pending.push({ state, previous, command });

    // Si un listener despacha otro comando, su aviso espera a que termine el
    // que está en curso. Así todos los listeners reciben los cambios en orden.
    if (this.#notifying) return state;

    this.#notifying = true;
    try {
      for (let change = this.#pending.shift(); change; change = this.#pending.shift()) {
        this.#onDidChange.emit(change);
      }
    } finally {
      this.#notifying = false;
    }
    return state;
  }

  /**
   * Layout listo para guardar. `JSON.stringify(model)` usa este método.
   *
   * @returns {SerializedLayout}
   */
  toJSON() {
    return serializeLayout(this.#state);
  }

  /**
   * Sustituye el layout entero. Equivale a despachar el comando `load`.
   *
   * @param {LayoutInput} layout
   */
  fromJSON(layout) {
    this.dispatch({ type: 'load', layout });
  }

  /** Retira los listeners. El estado se puede seguir leyendo. */
  dispose() {
    this.#onDidChange.dispose();
  }
}
