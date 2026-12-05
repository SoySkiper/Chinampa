import { describe, expect, it, vi } from 'vitest';
import { rethrowLater, safely } from './safely.js';

describe('safely', () => {
  it('devuelve lo que devuelve la función', () => {
    const onError = vi.fn();

    expect(safely(() => 42, onError)).toBe(42);
    expect(onError).not.toHaveBeenCalled();
  });

  it('si la función lanza, entrega el error a `onError` y devuelve `undefined`', () => {
    const error = new Error('boom');
    const onError = vi.fn();

    const result = safely(() => {
      throw error;
    }, onError);

    expect(result).toBeUndefined();
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
  });
});

describe('rethrowLater', () => {
  it('no lanza en el momento: relanza el error en una microtarea', async () => {
    const error = new Error('boom');
    const queue = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(() => {});

    expect(() => rethrowLater(error)).not.toThrow();

    expect(queue).toHaveBeenCalledOnce();
    expect(queue.mock.calls[0][0]).toThrow(error);
    queue.mockRestore();
  });
});
