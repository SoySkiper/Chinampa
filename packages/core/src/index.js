export { BusError, MessageBus } from './bus/message-bus.js';
export { createDock } from './dock/dock.js';
export { Grid } from './grid/grid.js';
export { DisposableStore, toDisposable } from './lifecycle/disposable.js';
export { Emitter } from './lifecycle/emitter.js';
export { applyCommand } from './model/commands.js';
export { LayoutModel } from './model/layout-model.js';
export {
  EMPTY_LAYOUT,
  LayoutError,
  findBranch,
  findGroup,
  findPanel,
  findWindow,
  getActiveGroup,
  getActivePanel,
  getGroups,
  getMaximizedGroup,
  getPanels,
  getWindowOf,
} from './model/layout.js';
export { LAYOUT_VERSION, deserializeLayout, serializeLayout } from './model/serialize.js';
export { Splitview } from './splitview/splitview.js';

/** @typedef {import('./bus/message-bus.js').BusErrorCode} BusErrorCode */
/** @typedef {import('./bus/message-bus.js').EventMap} EventMap */
/** @typedef {import('./bus/message-bus.js').MessageBusOptions} MessageBusOptions */
/** @typedef {import('./bus/message-bus.js').RequestContext} RequestContext */
/** @typedef {import('./bus/message-bus.js').RequestMap} RequestMap */
/** @typedef {import('./bus/message-bus.js').RequestOptions} RequestOptions */
/** @typedef {import('./dock/dock.js').ActiveGroupEvent} ActiveGroupEvent */
/** @typedef {import('./dock/dock.js').ActivePanelEvent} ActivePanelEvent */
/** @typedef {import('./dock/dock.js').AddPanelOptions} AddPanelOptions */
/** @typedef {import('./dock/dock.js').Dock} Dock */
/** @typedef {import('./dock/dock.js').DockLabels} DockLabels */
/** @typedef {import('./dock/dock.js').DockOptions} DockOptions */
/** @typedef {import('./dock/dock.js').DockPlugin} DockPlugin */
/** @typedef {import('./dock/dock.js').DragEndEvent} DragEndEvent */
/** @typedef {import('./dock/dock.js').DragStartEvent} DragStartEvent */
/** @typedef {import('./dock/dock.js').GroupEvent} GroupEvent */
/** @typedef {import('./dock/dock.js').HostedWindow} HostedWindow */
/** @typedef {import('./dock/dock.js').PanelEvent} PanelEvent */
/** @typedef {import('./dock/dock.js').PluginContext} PluginContext */
/** @typedef {import('./dock/group-view.js').GroupHeader} GroupHeader */
/** @typedef {import('./dock/group-view.js').HeaderContext} HeaderContext */
/** @typedef {import('./dock/group-view.js').HeaderDecorator} HeaderDecorator */
/** @typedef {import('./dock/group-view.js').HeaderFactory} HeaderFactory */
/** @typedef {import('./dock/group-view.js').HeaderRenderer} HeaderRenderer */
/**
 * @template T
 * @typedef {import('./dock/group-view.js').Registry<T>} Registry
 */
/** @typedef {import('./dock/panel-layer.js').PanelContext} PanelContext */
/** @typedef {import('./dock/panel-layer.js').PanelFactory} PanelFactory */
/** @typedef {import('./dock/panel-layer.js').PanelRenderer} PanelRenderer */
/** @typedef {import('./dock/window-layer.js').WindowDecorator} WindowDecorator */
/** @typedef {import('./dock/window-layer.js').WindowFrame} WindowFrame */
/** @typedef {import('./dnd/drag-controller.js').DragSource} DragSource */
/** @typedef {import('./dnd/drag-controller.js').DropCandidate} DropCandidate */
/** @typedef {import('./dnd/drag-controller.js').DropProposal} DropProposal */
/** @typedef {import('./dnd/drag-controller.js').DropQuery} DropQuery */
/** @typedef {import('./dnd/drag-controller.js').DropResolver} DropResolver */
/** @typedef {import('./grid/geometry.js').GridLayout} GridLayout */
/** @typedef {import('./grid/geometry.js').Rect} Rect */
/** @typedef {import('./grid/grid.js').GridGroupView} GridGroupView */
/** @typedef {import('./grid/grid.js').GridOptions} GridOptions */
/** @typedef {import('./grid/grid.js').GridRender} GridRender */
/**
 * @template T
 * @typedef {import('./lifecycle/decorations.js').Decorator<T>} Decorator
 */
/** @typedef {import('./lifecycle/disposable.js').Disposable} Disposable */
/** @typedef {import('./lifecycle/emitter.js').EmitterOptions} EmitterOptions */
/**
 * @template T
 * @typedef {import('./lifecycle/emitter.js').Subscribe<T>} Subscribe
 */
/** @typedef {import('./model/commands.js').GroupChanges} GroupChanges */
/** @typedef {import('./model/commands.js').LayoutCommand} LayoutCommand */
/** @typedef {import('./model/commands.js').LayoutPosition} LayoutPosition */
/** @typedef {import('./model/commands.js').LayoutTarget} LayoutTarget */
/** @typedef {import('./model/commands.js').PanelChanges} PanelChanges */
/** @typedef {import('./model/commands.js').WindowChanges} WindowChanges */
/** @typedef {import('./model/layout-model.js').LayoutChange} LayoutChange */
/** @typedef {import('./model/layout-model.js').LayoutModelOptions} LayoutModelOptions */
/** @typedef {import('./model/layout.js').BranchNode} BranchNode */
/** @typedef {import('./model/layout.js').GroupNode} GroupNode */
/** @typedef {import('./model/layout.js').GroupOptions} GroupOptions */
/** @typedef {import('./model/layout.js').LayoutErrorCode} LayoutErrorCode */
/** @typedef {import('./model/layout.js').LayoutNode} LayoutNode */
/** @typedef {import('./model/layout.js').LayoutState} LayoutState */
/** @typedef {import('./model/layout.js').LayoutWindow} LayoutWindow */
/** @typedef {import('./model/layout.js').NewPanel} NewPanel */
/** @typedef {import('./model/layout.js').PanelLocation} PanelLocation */
/** @typedef {import('./model/layout.js').PanelState} PanelState */
/** @typedef {import('./model/layout.js').WindowBounds} WindowBounds */
/** @typedef {import('./model/serialize.js').BranchInput} BranchInput */
/** @typedef {import('./model/serialize.js').GroupInput} GroupInput */
/** @typedef {import('./model/serialize.js').LayoutInput} LayoutInput */
/** @typedef {import('./model/serialize.js').SerializedLayout} SerializedLayout */
/** @typedef {import('./model/serialize.js').WindowInput} WindowInput */
/** @typedef {import('./splitview/splitview.js').AddViewOptions} AddViewOptions */
/** @typedef {import('./splitview/splitview.js').Orientation} Orientation */
/** @typedef {import('./splitview/splitview.js').SplitviewOptions} SplitviewOptions */
/** @typedef {import('./splitview/splitview.js').SplitviewView} SplitviewView */
