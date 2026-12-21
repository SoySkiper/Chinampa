import { describe, expect, it, vi } from 'vitest';
import { LayoutModel } from './layout-model.js';
import { EMPTY_LAYOUT, LayoutError } from './layout.js';
import { problems, sketch } from './testing.js';

/** @typedef {import('./commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./layout-model.js').LayoutChange} LayoutChange */

/**
 * @param {string} id
 * @returns {LayoutCommand}
 */
const add = (id) => ({ type: 'addPanel', panel: { id } });

describe('LayoutModel', () => {
  it('empieza con un layout vacío', () => {
    expect(new LayoutModel().state).toBe(EMPTY_LAYOUT);
  });

  it('puede empezar con un layout guardado o escrito a mano', () => {
    const model = new LayoutModel({
      layout: { version: 1, root: { type: 'group', panels: [{ id: 'a' }, { id: 'b' }] } },
    });

    expect(sketch(model.state)).toBe('>(a* b)');
    expect(problems(model.state)).toEqual([]);
  });

  it('rechaza un layout inicial que no es válido', () => {
    expect(() => new LayoutModel({ layout: /** @type {any} */ ({ version: 2 }) })).toThrow(LayoutError);
  });

  it('dispatch aplica el comando y devuelve el estado nuevo', () => {
    const model = new LayoutModel();

    const state = model.dispatch(add('a'));

    expect(state).toBe(model.state);
    expect(sketch(state)).toBe('>(a*)');
  });

  it('un comando despachado con un gesto lo lleva en su cambio, y los demás no', () => {
    const model = new LayoutModel();
    /** @type {(number | undefined)[]} */
    const gestures = [];
    model.onDidChange((change) => gestures.push(change.gesture));
    const first = model.createGesture();
    const second = model.createGesture();

    model.dispatch(add('a'), first);
    model.dispatch(add('b'), first);
    model.dispatch(add('c'));
    model.dispatch(add('d'), second);

    expect(first).not.toBe(second);
    expect(gestures).toEqual([first, first, undefined, second]);
  });

  it('avisa de cada cambio con el estado nuevo, el anterior y el comando', () => {
    const model = new LayoutModel();
    /** @type {LayoutChange[]} */
    const changes = [];
    model.onDidChange((change) => changes.push(change));
    const first = add('a');
    const second = add('b');

    model.dispatch(first);
    const middle = model.state;
    model.dispatch(second);

    expect(changes).toEqual([
      { state: middle, previous: EMPTY_LAYOUT, command: first },
      { state: model.state, previous: middle, command: second },
    ]);
    expect(changes[1].previous).toBe(middle);
  });

  it('un comando que no cambia nada no avisa', () => {
    const model = new LayoutModel();
    model.dispatch(add('a'));
    const listener = vi.fn();
    model.onDidChange(listener);

    const state = model.dispatch({ type: 'setActivePanel', panelId: 'a' });

    expect(listener).not.toHaveBeenCalled();
    expect(state).toBe(model.state);
  });

  it('un comando rechazado no cambia el estado ni avisa', () => {
    const model = new LayoutModel();
    model.dispatch(add('a'));
    const before = model.state;
    const listener = vi.fn();
    model.onDidChange(listener);

    expect(() => model.dispatch(add('a'))).toThrow(LayoutError);

    expect(model.state).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('un listener se puede retirar', () => {
    const model = new LayoutModel();
    const listener = vi.fn();
    const subscription = model.onDidChange(listener);

    subscription.dispose();
    model.dispatch(add('a'));

    expect(listener).not.toHaveBeenCalled();
  });

  it('si un listener despacha otro comando, todos reciben los cambios en orden', () => {
    const model = new LayoutModel();
    /** @type {string[]} */
    const seen = [];
    model.onDidChange(({ command }) => {
      seen.push(`primero:${command.type}`);
      if (command.type === 'addPanel') model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'A' } });
    });
    model.onDidChange(({ command, state, previous }) => {
      seen.push(`segundo:${command.type}`);
      expect(state).not.toBe(previous);
    });

    model.dispatch(add('a'));

    expect(seen).toEqual(['primero:addPanel', 'segundo:addPanel', 'primero:updatePanel', 'segundo:updatePanel']);
  });

  it('dentro de un listener, el estado del modelo ya incluye los comandos anidados', () => {
    const model = new LayoutModel();
    /** @type {string[]} */
    const titles = [];
    model.onDidChange(({ command }) => {
      if (command.type === 'addPanel') model.dispatch({ type: 'updatePanel', panelId: 'a', changes: { title: 'A' } });
    });
    model.onDidChange(({ state }) => {
      titles.push(`${state.root?.type === 'group' ? state.root.panels[0].title : ''}`);
    });

    model.dispatch(add('a'));

    expect(titles).toEqual(['undefined', 'A']);
    expect(sketch(model.state)).toBe('>(a*)');
  });

  it('el error de un listener no interrumpe a los demás ni a dispatch', () => {
    const errors = /** @type {unknown[]} */ ([]);
    const model = new LayoutModel({ onListenerError: (error) => errors.push(error) });
    const failure = new Error('listener roto');
    const listener = vi.fn();
    model.onDidChange(() => {
      throw failure;
    });
    model.onDidChange(listener);

    model.dispatch(add('a'));
    model.dispatch(add('b'));

    expect(errors).toEqual([failure, failure]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(sketch(model.state)).toBe('>(a b*)');
  });

  it('toJSON y fromJSON guardan y recuperan el layout', () => {
    const model = new LayoutModel();
    model.dispatch(add('a'));
    model.dispatch({ type: 'addPanel', panel: { id: 'b' }, target: { position: 'right' } });
    const saved = JSON.stringify(model);

    const restored = new LayoutModel();
    restored.fromJSON(JSON.parse(saved));

    expect(restored.state).toEqual(model.state);
    expect(sketch(restored.state)).toBe('H[(a*) >(b*)]');
  });

  it('fromJSON avisa con el comando load', () => {
    const model = new LayoutModel();
    /** @type {LayoutChange[]} */
    const changes = [];
    model.onDidChange((change) => changes.push(change));
    const layout = { version: /** @type {const} */ (1), root: null, nextId: 5 };

    model.fromJSON(layout);

    expect(changes).toEqual([{ state: model.state, previous: EMPTY_LAYOUT, command: { type: 'load', layout } }]);
  });

  it('tras dispose no avisa, pero el estado se puede seguir leyendo', () => {
    const model = new LayoutModel();
    const listener = vi.fn();
    model.onDidChange(listener);

    model.dispose();
    model.dispatch(add('a'));

    expect(listener).not.toHaveBeenCalled();
    expect(sketch(model.state)).toBe('>(a*)');
  });
});
