import { NOOP_DISPOSABLE, toDisposable } from '../lifecycle/disposable.js';
import { Emitter } from '../lifecycle/emitter.js';

/** @typedef {import('../lifecycle/disposable.js').Disposable} Disposable */

/**
 * - `no-handler`: nadie atiende las peticiones de ese tema.
 * - `duplicate-handler`: el tema ya tiene quien lo atienda.
 * - `handler-removed`: el handler se retiró con la petición en curso.
 * - `disposed`: el bus se destruyó.
 *
 * @typedef {'no-handler' | 'duplicate-handler' | 'handler-removed' | 'disposed'} BusErrorCode
 */

export class BusError extends Error {
  /**
   * @param {BusErrorCode} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'BusError';
    /** @type {BusErrorCode} */
    this.code = code;
  }
}

/**
 * Avisos del bus: nombre del tema → tipo de su payload.
 *
 * @typedef {Record<string, any>} EventMap
 */

/**
 * Peticiones del bus: nombre del tema → firma `(payload) => resultado`.
 *
 * @typedef {Record<string, (payload: any) => any>} RequestMap
 */

/**
 * @typedef {Object} RequestOptions
 * @property {AbortSignal} [signal] Cancela la petición: la promesa se rechaza
 *   con el motivo del abort y el handler recibe el aviso por su propio `signal`.
 */

/**
 * @typedef {Object} RequestContext
 * @property {AbortSignal} signal Se aborta cuando quien pidió cancela, cuando
 *   el handler se retira o cuando el bus se destruye. El handler lo usa para
 *   deshacer lo que tenga a medias (por ejemplo, salir del modo pick).
 */

/**
 * @template {(payload: any) => any} F
 * @typedef {F extends (payload: infer P) => any ? P : never} RequestPayload
 */

/**
 * @template {(payload: any) => any} F
 * @typedef {Awaited<ReturnType<F>>} RequestResult
 */

/**
 * Argumentos de `emit` tras el tema: el payload es opcional solo si su tipo
 * admite `undefined`.
 *
 * @template T
 * @typedef {undefined extends T ? [payload?: T] : [payload: T]} EmitArgs
 */

/**
 * Argumentos de `request` tras el tema.
 *
 * @template T
 * @typedef {undefined extends T
 *   ? [payload?: T, options?: RequestOptions]
 *   : [payload: T, options?: RequestOptions]} RequestArgs
 */

/**
 * @typedef {Object} MessageBusOptions
 * @property {(error: unknown) => void} [onListenerError] Recibe los errores
 *   que lanzan los listeners de `on`. Por defecto se relanzan fuera de la
 *   emisión, como errores no capturados.
 */

/**
 * @typedef {Object} HandlerEntry
 * @property {(payload: any, context: RequestContext) => any} handler
 * @property {Set<(error: unknown) => void>} cancels Cancela cada petición en curso.
 */

/**
 * @param {HandlerEntry} entry
 * @param {unknown} error
 */
function cancelPending(entry, error) {
  for (const cancel of [...entry.cancels]) cancel(error);
}

/**
 * Canal de comunicación entre paneles, estén en la ventana que estén.
 *
 * Tiene dos patrones:
 * - Avisos: `emit` entrega un payload a todos los `on` del tema.
 * - Peticiones: `request` pide algo y espera la respuesta del único `handle`
 *   del tema. Sirve para flujos como "elige un punto en el mapa".
 *
 * Los payloads y resultados deben ser datos planos (lo que acepta
 * `structuredClone`), para que el bus pueda cruzar páginas independientes más
 * adelante sin cambiar esta API.
 *
 * @template {EventMap} [TEvents=EventMap]
 * @template {RequestMap} [TRequests=RequestMap]
 */
export class MessageBus {
  /** @type {Map<string, Emitter<any>>} */
  #emitters = new Map();
  /** @type {Map<string, HandlerEntry>} */
  #handlers = new Map();
  #disposed = false;
  /** @type {MessageBusOptions} */
  #options;

  /** @param {MessageBusOptions} [options] */
  constructor(options = {}) {
    this.#options = options;
  }

  /**
   * Escucha los avisos de un tema.
   *
   * @template {keyof TEvents & string} K
   * @param {K} topic
   * @param {(payload: TEvents[K]) => void} listener
   * @returns {Disposable}
   */
  on(topic, listener) {
    if (this.#disposed) return NOOP_DISPOSABLE;

    let emitter = this.#emitters.get(topic);
    if (!emitter) {
      emitter = new Emitter({ onListenerError: this.#options.onListenerError });
      this.#emitters.set(topic, emitter);
    }

    const topicEmitter = emitter;
    const subscription = topicEmitter.on(listener);
    return toDisposable(() => {
      subscription.dispose();
      // Un tema sin listeners no deja rastro en el bus.
      if (topicEmitter.listenerCount === 0 && this.#emitters.get(topic) === topicEmitter) {
        this.#emitters.delete(topic);
      }
    });
  }

  /**
   * Envía un aviso a quienes escuchan el tema. Si no escucha nadie, no hace nada.
   *
   * @template {keyof TEvents & string} K
   * @param {K} topic
   * @param {EmitArgs<TEvents[K]>} args
   */
  emit(topic, ...args) {
    this.#emitters.get(topic)?.emit(args[0]);
  }

  /**
   * Registra quién atiende las peticiones de un tema. Solo puede haber un
   * handler por tema: así quien pide sabe quién responde.
   *
   * El `Disposable` devuelto retira el handler y rechaza con `handler-removed`
   * las peticiones que tuviera en curso.
   *
   * @template {keyof TRequests & string} K
   * @param {K} topic
   * @param {(
   *   payload: RequestPayload<TRequests[K]>,
   *   context: RequestContext,
   * ) => RequestResult<TRequests[K]> | Promise<RequestResult<TRequests[K]>>} handler
   * @returns {Disposable}
   */
  handle(topic, handler) {
    if (this.#disposed) return NOOP_DISPOSABLE;
    if (this.#handlers.has(topic)) {
      throw new BusError('duplicate-handler', `El tema "${topic}" ya tiene un handler`);
    }

    /** @type {HandlerEntry} */
    const entry = { handler, cancels: new Set() };
    this.#handlers.set(topic, entry);

    return toDisposable(() => {
      if (this.#handlers.get(topic) === entry) this.#handlers.delete(topic);
      cancelPending(
        entry,
        new BusError('handler-removed', `El handler de "${topic}" se retiró con la petición en curso`),
      );
    });
  }

  /**
   * Pide algo al handler del tema y espera su respuesta.
   *
   * La promesa se rechaza con `BusError` si no hay handler (`no-handler`), si
   * el handler se retira antes de responder (`handler-removed`) o si el bus se
   * destruye (`disposed`). Si el handler lanza, se rechaza con su error. Si se
   * cancela con `options.signal`, se rechaza con el motivo del abort.
   *
   * @template {keyof TRequests & string} K
   * @param {K} topic
   * @param {RequestArgs<RequestPayload<TRequests[K]>>} args
   * @returns {Promise<RequestResult<TRequests[K]>>}
   */
  request(topic, ...args) {
    const [payload, options] = args;

    if (this.#disposed) {
      return Promise.reject(new BusError('disposed', 'El bus está destruido'));
    }
    const entry = this.#handlers.get(topic);
    if (!entry) {
      return Promise.reject(new BusError('no-handler', `Nadie atiende las peticiones de "${topic}"`));
    }
    const callerSignal = options?.signal;
    if (callerSignal?.aborted) {
      return Promise.reject(callerSignal.reason);
    }

    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;

      /** @param {() => void} settle */
      const finish = (settle) => {
        if (settled) return;
        settled = true;
        entry.cancels.delete(cancel);
        callerSignal?.removeEventListener('abort', onCallerAbort);
        settle();
      };

      /** @param {unknown} error */
      const cancel = (error) => {
        finish(() => {
          controller.abort(error);
          reject(error);
        });
      };
      const onCallerAbort = () => cancel(callerSignal?.reason);

      entry.cancels.add(cancel);
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

      let result;
      try {
        result = entry.handler(payload, { signal: controller.signal });
      } catch (error) {
        finish(() => reject(error));
        return;
      }

      Promise.resolve(result).then(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error)),
      );
    });
  }

  /**
   * Destruye el bus: retira listeners y handlers y rechaza con `disposed` las
   * peticiones en curso. Después, `on` y `handle` no registran nada.
   */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;

    const error = new BusError('disposed', 'El bus se destruyó con la petición en curso');
    for (const entry of this.#handlers.values()) cancelPending(entry, error);
    this.#handlers.clear();

    for (const emitter of this.#emitters.values()) emitter.dispose();
    this.#emitters.clear();
  }
}
