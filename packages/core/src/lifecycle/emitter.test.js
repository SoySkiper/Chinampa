import { describe, expect, it, vi } from 'vitest';
import { Emitter } from './emitter.js';

describe('Emitter', () => {
  it('entrega el valor a los listeners en orden de alta', () => {
    /** @type {string[]} */
    const calls = [];
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    emitter.on((value) => calls.push(`a:${value}`));
    emitter.on((value) => calls.push(`b:${value}`));

    emitter.emit(7);

    expect(calls).toEqual(['a:7', 'b:7']);
  });

  it('un listener retirado deja de recibir', () => {
    const listener = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    const subscription = emitter.on(listener);

    subscription.dispose();
    emitter.emit(1);

    expect(listener).not.toHaveBeenCalled();
    expect(emitter.listenerCount).toBe(0);
  });

  it('la misma función suscrita dos veces son dos suscripciones', () => {
    const listener = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    const first = emitter.on(listener);
    emitter.on(listener);

    first.dispose();
    emitter.emit(1);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('`on` funciona separada de la instancia', () => {
    const listener = vi.fn();
    /** @type {Emitter<string>} */
    const emitter = new Emitter();
    const { on } = emitter;

    on(listener);
    emitter.emit('hola');

    expect(listener).toHaveBeenCalledWith('hola');
  });

  it('once recibe solo la primera emisión', () => {
    const listener = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    emitter.once(listener);

    emitter.emit(1);
    emitter.emit(2);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(1);
  });

  it('quien se suscribe durante una emisión no la recibe', () => {
    const late = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    emitter.on(() => {
      emitter.on(late);
    });

    emitter.emit(1);

    expect(late).not.toHaveBeenCalled();
  });

  it('quien es retirado antes de su turno no recibe la emisión', () => {
    const second = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    emitter.on(() => subscription.dispose());
    const subscription = emitter.on(second);

    emitter.emit(1);

    expect(second).not.toHaveBeenCalled();
  });

  it('un listener que lanza no interrumpe a los demás ni a quien emite', () => {
    const error = new Error('fallo del listener');
    const onListenerError = vi.fn();
    const next = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter({ onListenerError });
    emitter.on(() => {
      throw error;
    });
    emitter.on(next);

    expect(() => emitter.emit(1)).not.toThrow();

    expect(next).toHaveBeenCalledWith(1);
    expect(onListenerError).toHaveBeenCalledWith(error);
  });

  it('tras dispose no entrega ni admite suscripciones', () => {
    const before = vi.fn();
    const after = vi.fn();
    /** @type {Emitter<number>} */
    const emitter = new Emitter();
    emitter.on(before);

    emitter.dispose();
    emitter.on(after);
    emitter.emit(1);

    expect(before).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
    expect(emitter.listenerCount).toBe(0);
  });
});
