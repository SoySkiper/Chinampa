import { describe, expect, it, vi } from 'vitest';
import { Decorations } from './decorations.js';

/** Conjunto de textos, con los errores a la vista. */
function setup() {
  const onError = vi.fn();
  /** @type {Decorations<string>} */
  const decorations = new Decorations(onError);
  return { decorations, onError };
}

describe('Decorations', () => {
  it('aplica cada decorador a los elementos que hay y a los que vengan', () => {
    const { decorations } = setup();
    decorations.add('a');
    const decorator = vi.fn();

    decorations.decorate(decorator);
    decorations.add('b');

    expect(decorator.mock.calls).toEqual([['a'], ['b']]);
  });

  it('un elemento que ya está no se decora otra vez', () => {
    const { decorations } = setup();
    const decorator = vi.fn();
    decorations.decorate(decorator);

    decorations.add('a');
    decorations.add('a');

    expect(decorator).toHaveBeenCalledOnce();
  });

  it('libera lo de un elemento cuando sale del conjunto', () => {
    const { decorations } = setup();
    /** @type {Map<string, import('vitest').Mock>} */
    const released = new Map();
    decorations.decorate((target) => {
      const dispose = vi.fn();
      released.set(target, dispose);
      return { dispose };
    });
    decorations.add('a');
    decorations.add('b');

    decorations.remove('a');
    decorations.remove('a');
    decorations.remove('no-estaba');

    expect(released.get('a')).toHaveBeenCalledOnce();
    expect(released.get('b')).not.toHaveBeenCalled();
  });

  it('al retirar un decorador, se libera en todos y ya no se aplica a los nuevos', () => {
    const { decorations } = setup();
    const dispose = vi.fn();
    const decorator = vi.fn(() => ({ dispose }));
    const other = vi.fn();
    decorations.add('a');
    decorations.add('b');
    const decoration = decorations.decorate(decorator);
    decorations.decorate(other);

    decoration.dispose();
    decoration.dispose();
    decorations.add('c');

    expect(dispose).toHaveBeenCalledTimes(2);
    expect(decorator).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(3);
  });

  it('un decorador no tiene por qué devolver nada', () => {
    const { decorations, onError } = setup();
    decorations.add('a');

    const decoration = decorations.decorate(() => {});
    decorations.remove('a');
    decoration.dispose();

    expect(onError).not.toHaveBeenCalled();
  });

  it('si un decorador falla, el error va a `onError` y los demás se aplican', () => {
    const { decorations, onError } = setup();
    const error = new Error('decorador roto');
    const next = vi.fn();
    decorations.decorate(() => {
      throw error;
    });
    decorations.decorate(next);

    decorations.add('a');

    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(next).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('si falla al liberarse, también, y se libera lo demás', () => {
    const { decorations, onError } = setup();
    const error = new Error('no se deja quitar');
    const dispose = vi.fn();
    decorations.decorate(() => ({
      dispose: () => {
        throw error;
      },
    }));
    decorations.decorate(() => ({ dispose }));
    decorations.add('a');

    decorations.remove('a');

    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('si un decorador saca el elemento del conjunto, lo que devuelve se libera', () => {
    const { decorations } = setup();
    const dispose = vi.fn();
    const later = vi.fn();
    decorations.decorate((target) => {
      decorations.remove(target);
      return { dispose };
    });
    decorations.decorate(later);

    decorations.add('a');
    decorations.add('a');

    expect(dispose).toHaveBeenCalledTimes(2);
    // Los que quedaban por aplicar ya no tienen a qué.
    expect(later).not.toHaveBeenCalled();
  });

  it('`dispose` libera lo de todos y olvida los decoradores', () => {
    const { decorations } = setup();
    const dispose = vi.fn();
    const decorator = vi.fn(() => ({ dispose }));
    decorations.decorate(decorator);
    decorations.add('a');
    decorations.add('b');

    decorations.dispose();
    decorations.dispose();
    decorations.add('c');

    expect(dispose).toHaveBeenCalledTimes(2);
    expect(decorator).toHaveBeenCalledTimes(2);
  });
});
