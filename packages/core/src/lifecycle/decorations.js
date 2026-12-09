import { toDisposable } from './disposable.js';
import { safely } from './safely.js';

/** @typedef {import('./disposable.js').Disposable} Disposable */

/**
 * Añade algo a un elemento. Lo que devuelve se libera cuando el elemento
 * desaparece o cuando el decorador se retira.
 *
 * @template T
 * @typedef {(target: T) => Disposable | void} Decorator
 */

/**
 * Decoradores de un conjunto que cambia: cada uno se aplica a los elementos
 * que hay y a los que vengan.
 *
 * @template T
 */
export class Decorations {
  /** Elemento → lo que le ha puesto cada decorador. @type {Map<T, Map<Decorator<T>, Disposable | void>>} */
  #targets = new Map();
  /** @type {Set<Decorator<T>>} */
  #decorators = new Set();
  /** @type {(error: unknown) => void} */
  #onError;

  /** @param {(error: unknown) => void} onError Recibe los errores de los decoradores. */
  constructor(onError) {
    this.#onError = onError;
  }

  /**
   * Mete un elemento en el conjunto y le aplica los decoradores que hay.
   *
   * @param {T} target
   */
  add(target) {
    if (this.#targets.has(target)) return;

    const applied = new Map();
    this.#targets.set(target, applied);
    for (const decorator of this.#decorators) {
      // Un decorador puede haberlo sacado del conjunto.
      if (this.#targets.get(target) !== applied) break;
      this.#apply(target, decorator);
    }
  }

  /**
   * Saca un elemento del conjunto y libera lo que tenía puesto.
   *
   * @param {T} target
   */
  remove(target) {
    const applied = this.#targets.get(target);
    this.#targets.delete(target);
    for (const decoration of applied?.values() ?? []) this.#release(decoration);
  }

  /**
   * Aplica `decorator` a cada elemento, a los que hay y a los que vengan.
   *
   * @param {Decorator<T>} decorator
   * @returns {Disposable} Lo retira de todos.
   */
  decorate(decorator) {
    this.#decorators.add(decorator);
    for (const target of [...this.#targets.keys()]) {
      if (this.#targets.has(target)) this.#apply(target, decorator);
    }

    return toDisposable(() => {
      this.#decorators.delete(decorator);
      for (const applied of this.#targets.values()) {
        const decoration = applied.get(decorator);
        applied.delete(decorator);
        this.#release(decoration);
      }
    });
  }

  /** Vacía el conjunto y olvida los decoradores. */
  dispose() {
    this.#decorators.clear();
    for (const target of [...this.#targets.keys()]) this.remove(target);
  }

  /**
   * @param {T} target
   * @param {Decorator<T>} decorator
   */
  #apply(target, decorator) {
    const decoration = safely(() => decorator(target), this.#onError);
    // El decorador puede haber sacado el elemento del conjunto.
    const applied = this.#targets.get(target);
    if (applied) applied.set(decorator, decoration);
    else this.#release(decoration);
  }

  /** @param {Disposable | void} decoration */
  #release(decoration) {
    if (decoration) safely(() => decoration.dispose(), this.#onError);
  }
}
