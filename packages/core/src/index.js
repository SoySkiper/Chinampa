export { createDock } from './dock/dock.js';
export { DisposableStore, toDisposable } from './lifecycle/disposable.js';
export { Emitter } from './lifecycle/emitter.js';

/** @typedef {import('./dock/dock.js').Dock} Dock */
/** @typedef {import('./dock/dock.js').DockOptions} DockOptions */
/** @typedef {import('./lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('./lifecycle/emitter.js').EmitterOptions} EmitterOptions */
/**
 * @template T
 * @typedef {import('./lifecycle/emitter.js').Subscribe<T>} Subscribe
 */
