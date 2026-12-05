/**
 * Relanza `error` fuera de la pila actual, como error no capturado: queda a la
 * vista en la consola y no interrumpe a quien lo recibió.
 *
 * @param {unknown} error
 */
export function rethrowLater(error) {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * Ejecuta código ajeno al core, como un renderer o una cabecera propia. Si
 * lanza, entrega el error a `onError` y devuelve `undefined`, para que el core
 * no se quede a medias por un fallo que no es suyo.
 *
 * @template T
 * @param {() => T} run
 * @param {(error: unknown) => void} onError
 * @returns {T | undefined}
 */
export function safely(run, onError) {
  try {
    return run();
  } catch (error) {
    onError(error);
    return undefined;
  }
}
