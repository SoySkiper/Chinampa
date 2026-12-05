import { describe, expect, it, vi } from 'vitest';
import { DisposableStore, NOOP_DISPOSABLE, toDisposable } from './disposable.js';

describe('toDisposable', () => {
  it('ejecuta la limpieza una sola vez', () => {
    const cleanup = vi.fn();
    const disposable = toDisposable(cleanup);

    disposable.dispose();
    disposable.dispose();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe('NOOP_DISPOSABLE', () => {
  it('se puede liberar sin efecto', () => {
    expect(() => NOOP_DISPOSABLE.dispose()).not.toThrow();
  });
});

describe('DisposableStore', () => {
  it('libera en orden inverso al de alta', () => {
    /** @type {string[]} */
    const order = [];
    const store = new DisposableStore();
    store.add(toDisposable(() => order.push('primero')));
    store.add(toDisposable(() => order.push('segundo')));
    store.add(toDisposable(() => order.push('tercero')));

    store.dispose();

    expect(order).toEqual(['tercero', 'segundo', 'primero']);
  });

  it('add devuelve el mismo disposable que recibe', () => {
    const store = new DisposableStore();
    const disposable = toDisposable(() => {});

    expect(store.add(disposable)).toBe(disposable);
  });

  it('dispose se puede llamar dos veces', () => {
    const cleanup = vi.fn();
    const store = new DisposableStore();
    store.add(toDisposable(cleanup));

    store.dispose();
    store.dispose();

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(store.isDisposed).toBe(true);
  });

  it('libera al momento lo que se añade a un store ya liberado', () => {
    const cleanup = vi.fn();
    const store = new DisposableStore();
    store.dispose();

    store.add(toDisposable(cleanup));

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('si un dispose lanza, libera los demás y relanza el error', () => {
    const cleanup = vi.fn();
    const error = new Error('fallo');
    const store = new DisposableStore();
    store.add(toDisposable(cleanup));
    store.add(
      toDisposable(() => {
        throw error;
      }),
    );

    expect(() => store.dispose()).toThrow(error);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('si lanzan varios, relanza un AggregateError con todos', () => {
    const first = new Error('uno');
    const second = new Error('dos');
    const store = new DisposableStore();
    store.add(
      toDisposable(() => {
        throw first;
      }),
    );
    store.add(
      toDisposable(() => {
        throw second;
      }),
    );

    let thrown;
    try {
      store.dispose();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    expect(/** @type {AggregateError} */ (thrown).errors).toEqual([second, first]);
  });
});
