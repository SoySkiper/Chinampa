export { BusError, MessageBus } from './bus/message-bus.js';
export { createDock } from './dock/dock.js';
export { DisposableStore, toDisposable } from './lifecycle/disposable.js';
export { Emitter } from './lifecycle/emitter.js';
export { Splitview } from './splitview/splitview.js';

/** @typedef {import('./bus/message-bus.js').BusErrorCode} BusErrorCode */
/** @typedef {import('./bus/message-bus.js').EventMap} EventMap */
/** @typedef {import('./bus/message-bus.js').MessageBusOptions} MessageBusOptions */
/** @typedef {import('./bus/message-bus.js').RequestContext} RequestContext */
/** @typedef {import('./bus/message-bus.js').RequestMap} RequestMap */
/** @typedef {import('./bus/message-bus.js').RequestOptions} RequestOptions */
/** @typedef {import('./dock/dock.js').Dock} Dock */
/** @typedef {import('./dock/dock.js').DockOptions} DockOptions */
/** @typedef {import('./lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('./lifecycle/emitter.js').EmitterOptions} EmitterOptions */
/**
 * @template T
 * @typedef {import('./lifecycle/emitter.js').Subscribe<T>} Subscribe
 */
/** @typedef {import('./splitview/splitview.js').AddViewOptions} AddViewOptions */
/** @typedef {import('./splitview/splitview.js').Orientation} Orientation */
/** @typedef {import('./splitview/splitview.js').SplitviewOptions} SplitviewOptions */
/** @typedef {import('./splitview/splitview.js').SplitviewView} SplitviewView */
