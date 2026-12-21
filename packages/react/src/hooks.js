import { EMPTY_LAYOUT, getActivePanel } from '@chinampa/core';
import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { DockContext, PanelSizeContext } from './context.js';
import { NO_SIZE } from './mounts.js';

/** @typedef {import('@chinampa/core').LayoutState} LayoutState */
/** @typedef {import('@chinampa/core').PanelState} PanelState */
/** @typedef {import('@chinampa/core').RequestContext} RequestContext */
/** @typedef {import('./context.js').DockHandle} DockHandle */
/** @typedef {import('./mounts.js').PanelSize} PanelSize */

const NO_SUBSCRIPTION = () => {};

/**
 * @param {unknown} a
 * @param {unknown} b
 */
function sameItems(a, b) {
  return (
    Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  );
}

/**
 * El dock en el que está el componente. Solo funciona dentro de un panel o de
 * una cabecera de `<Dock>`; fuera, el dock se obtiene con la `ref` de `<Dock>`.
 *
 * @returns {DockHandle}
 */
export function useDock() {
  const dock = useContext(DockContext);
  if (!dock) throw new Error('`useDock` solo funciona dentro de un panel o de una cabecera de <Dock>');
  return dock;
}

/**
 * Lee algo del layout y vuelve a pintar el componente cuando cambia.
 *
 * `select` recibe el estado inmutable del layout y devuelve lo que interesa;
 * el componente solo se vuelve a pintar si el resultado es otro. Un array con
 * los mismos elementos que el anterior cuenta como el mismo, así que valen
 * las consultas del core: `useLayoutState(getPanels)`. Sin `select` devuelve
 * el estado entero.
 *
 * Dentro de un panel o de una cabecera lee el dock en el que está. Fuera hay
 * que pasárselo; mientras sea `null`, lee un layout vacío.
 *
 * @template [T=LayoutState]
 * @param {(state: LayoutState) => T} [select]
 * @param {DockHandle | null} [dock]
 * @returns {T}
 */
export function useLayoutState(select, dock) {
  const inherited = useContext(DockContext);
  const target = dock ?? inherited;
  /** @type {import('react').RefObject<{ state: LayoutState, select: typeof select, value: T } | null>} */
  const cache = useRef(null);

  const subscribe = useCallback(
    (/** @type {() => void} */ notify) => {
      if (!target) return NO_SUBSCRIPTION;
      const subscription = target.onDidLayoutChange(notify);
      return () => subscription.dispose();
    },
    [target],
  );

  const getSnapshot = () => {
    const state = target ? target.model.state : EMPTY_LAYOUT;
    const last = cache.current;
    // React pide el valor varias veces por pintado y espera el mismo mientras
    // el estado no cambie, aunque `select` construya un objeto nuevo.
    if (last && last.state === state && last.select === select) return last.value;

    let value = select ? select(state) : /** @type {T} */ (state);
    if (last && sameItems(last.value, value)) value = last.value;
    cache.current = { state, select, value };
    return value;
  };

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Panel activo: el que está a la vista en el grupo con el foco. Solo falta si
 * el dock está vacío.
 *
 * @param {DockHandle | null} [dock] Como en `useLayoutState`.
 * @returns {PanelState | undefined}
 */
export function useActivePanel(dock) {
  return useLayoutState(getActivePanel, dock);
}

/**
 * Tamaño, en píxeles, del panel en el que está el componente, y lo vuelve a
 * pintar cuando cambia: es para lo que no se puede resolver con CSS, como
 * dar medidas a un canvas. Solo funciona dentro de un panel de `<Dock>`.
 *
 * Es `{ width: 0, height: 0 }` hasta que el panel se ve por primera vez, y
 * mientras está detrás de otra pestaña conserva el último que tuvo.
 *
 * @returns {PanelSize} El mismo objeto mientras el tamaño no cambie.
 */
export function usePanelSize() {
  const size = useContext(PanelSizeContext);
  if (!size) throw new Error('`usePanelSize` solo funciona dentro de un panel de <Dock>');
  return useSyncExternalStore(size.subscribe, size.get, getNoSize);
}

const getNoSize = () => NO_SIZE;

/**
 * Función estable que llama siempre a la última que se le ha dado: quien se
 * suscribe con ella no tiene que volver a suscribirse en cada pintado.
 *
 * @template {(...args: any[]) => any} F
 * @param {F} callback
 * @returns {(...args: Parameters<F>) => ReturnType<F>}
 */
function useLatest(callback) {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args) => latest.current(...args), []);
}

/**
 * Escucha los avisos de un tema del bus del dock mientras el componente está
 * montado. `listener` puede ser una función nueva en cada pintado.
 *
 * @param {string} topic
 * @param {(payload: any) => void} listener
 * @param {DockHandle | null} [dock] Como en `useLayoutState`.
 */
export function useBusEvent(topic, listener, dock) {
  const inherited = useContext(DockContext);
  const target = dock ?? inherited;
  const stable = useLatest(listener);

  useEffect(() => {
    if (!target) return undefined;
    const subscription = target.bus.on(topic, stable);
    return () => subscription.dispose();
  }, [target, topic, stable]);
}

/**
 * Atiende las peticiones de un tema del bus del dock mientras el componente
 * está montado. Solo puede haber un handler por tema: si ya hay otro, lanza
 * `BusError`.
 *
 * @param {string} topic
 * @param {(payload: any, context: RequestContext) => any} handler
 * @param {DockHandle | null} [dock] Como en `useLayoutState`.
 */
export function useBusHandler(topic, handler, dock) {
  const inherited = useContext(DockContext);
  const target = dock ?? inherited;
  const stable = useLatest(handler);

  useEffect(() => {
    if (!target) return undefined;
    const registration = target.bus.handle(topic, stable);
    return () => registration.dispose();
  }, [target, topic, stable]);
}
