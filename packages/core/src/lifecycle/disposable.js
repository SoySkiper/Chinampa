/**
 * Recurso que hay que liberar: un listener, un observer, un nodo del DOM.
 *
 * @typedef {Object} Disposable
 * @property {() => void} dispose Libera el recurso. Llamarlo más de una vez no tiene efecto.
 */

/**
 * Disposable que no hace nada.
 *
 * @type {Disposable}
 */
export const NOOP_DISPOSABLE = Object.freeze({ dispose() {} });

/**
 * Convierte una función de limpieza en un `Disposable` que la ejecuta una sola vez.
 *
 * @param {() => void} cleanup
 * @returns {Disposable}
 */
export function toDisposable(cleanup) {
  let done = false;
  return {
    dispose() {
      if (done) return;
      done = true;
      cleanup();
    },
  };
}

/**
 * Agrupa disposables para liberarlos juntos.
 *
 * Los libera en orden inverso al de alta, de modo que lo que se creó después
 * (y puede depender de lo anterior) se libera primero.
 */
export class DisposableStore {
  /** @type {Set<Disposable>} */
  #items = new Set();
  #disposed = false;

  get isDisposed() {
    return this.#disposed;
  }

  /**
   * Añade un disposable y lo devuelve. Si el store ya está liberado, lo libera
   * al momento para que no quede huérfano.
   *
   * @template {Disposable} T
   * @param {T} disposable
   * @returns {T}
   */
  add(disposable) {
    if (this.#disposed) {
      disposable.dispose();
    } else {
      this.#items.add(disposable);
    }
    return disposable;
  }

  /**
   * Libera todo lo añadido. Si algún `dispose` lanza, se liberan igualmente
   * los demás y el error se relanza al final (`AggregateError` si hay varios).
   */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    const items = [...this.#items].reverse();
    this.#items.clear();

    /** @type {unknown[]} */
    const errors = [];
    for (const item of items) {
      try {
        item.dispose();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, 'Fallaron varios dispose()');
  }
}
