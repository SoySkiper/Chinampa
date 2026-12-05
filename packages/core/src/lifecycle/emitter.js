import { NOOP_DISPOSABLE, toDisposable } from './disposable.js';

/** @typedef {import('./disposable.js').Disposable} Disposable */

/**
 * Función de suscripción a un evento: recibe un listener y devuelve el
 * `Disposable` que lo retira.
 *
 * @template T
 * @typedef {(listener: (value: T) => void) => Disposable} Subscribe
 */

/**
 * @typedef {Object} EmitterOptions
 * @property {(error: unknown) => void} [onListenerError] Recibe los errores
 *   que lanzan los listeners. Por defecto se relanzan fuera de la emisión,
 *   como errores no capturados.
 */

/** @param {unknown} error */
function rethrowLater(error) {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * Evento con un único tipo de valor.
 *
 * Un listener que lanza no interrumpe a los demás listeners ni a quien emite:
 * el código del core no puede quedar a medias por un error ajeno.
 *
 * @template T
 */
export class Emitter {
  /** @type {Set<{ listener: (value: T) => void }>} */
  #entries = new Set();
  #disposed = false;
  /** @type {(error: unknown) => void} */
  #onListenerError;

  /** @param {EmitterOptions} [options] */
  constructor(options = {}) {
    this.#onListenerError = options.onListenerError ?? rethrowLater;
  }

  get listenerCount() {
    return this.#entries.size;
  }

  /**
   * Suscribe un listener. Está ligada a la instancia, así que se puede exponer
   * suelta (`this.onDidChange = emitter.on`) sin dar acceso a `emit`.
   *
   * Suscribir dos veces la misma función crea dos suscripciones.
   *
   * @type {Subscribe<T>}
   */
  on = (listener) => {
    if (this.#disposed) return NOOP_DISPOSABLE;

    const entry = { listener };
    this.#entries.add(entry);
    return toDisposable(() => {
      this.#entries.delete(entry);
    });
  };

  /**
   * Suscribe un listener que se retira solo tras la primera emisión.
   *
   * @param {(value: T) => void} listener
   * @returns {Disposable}
   */
  once(listener) {
    const subscription = this.on((value) => {
      subscription.dispose();
      listener(value);
    });
    return subscription;
  }

  /**
   * Entrega `value` a los listeners, en orden de alta. Los que se suscriben
   * durante la emisión no la reciben; los que se retiran antes de su turno,
   * tampoco.
   *
   * @param {T} value
   */
  emit(value) {
    for (const entry of [...this.#entries]) {
      if (!this.#entries.has(entry)) continue;
      try {
        entry.listener(value);
      } catch (error) {
        this.#onListenerError(error);
      }
    }
  }

  /** Retira todos los listeners. Después, `on` no suscribe y `emit` no hace nada. */
  dispose() {
    this.#disposed = true;
    this.#entries.clear();
  }
}
