# Rendering Mechanism Documentation

> **Earlier component tree.** This page describes the previous lifecycle. For the current hooks, state,
> scene scheduling and examples, use [Migrating custom components](../migration-guides/scene-components.md)
> and [Block component](../components/block-component.md).

This document provides a detailed explanation of the rendering mechanism implemented in the library, focusing on the Component and CoreComponent classes and their lifecycles.

> **Note:** This document is part of a series on the rendering architecture. See also [Component Lifecycle](../system/component-lifecycle.md), [Scheduler System](../system/scheduler-system.md), and the integration document [Component Rendering and Lifecycle Integration](../system/component-rendering-lifecycle.md).

## Architecture Overview

The rendering mechanism is built upon a hierarchical tree structure with the following key components:

1. **Tree** - The base hierarchical structure that manages parent-child relationships with z-index ordering
2. **TreeCulling** - Coordinates preparation, viewport selection, and painting for a configured tree root
3. **CoreComponent** - The fundamental component class that implements tree traversal and child management
4. **Component** - Extends CoreComponent to add lifecycle hooks and state management
5. **Scheduler** - Manages the timing of updates and traversal of the component tree

## Component Structure

### Tree Class

The `Tree` class provides the foundational hierarchy structure with:
- Parent-child relationship management
- Z-index based ordering of children
- Traversal methods for walking the tree
- Own world-space bounds and per-node lifecycle state

### TreeCulling Class

Each configured tree root owns one `TreeCulling` coordinator with a shared tile index. A frame has
three steps:

1. **Requested work.** The root, new nodes and nodes that requested an update through
   `performRender()` prepare first, ancestors before descendants. Their data, children and geometry are
   final before anything paints, including when they are offscreen.
2. **Visibility.** When the viewport contains every indexed bound, every eligible node is visible.
   Otherwise visibility is kept between frames: a camera move rechecks only nodes in the parts of the
   previous and current viewports outside each other, plus nodes whose bounds changed. After a
   structural change the coordinator runs one complete selection, through tiles or a linear bounds scan
   for dense views. Bounds reach the tile index once per frame, right before publication.
3. **Painting.** One pass over the cached local paint order calls `iterate()` for visible and already
   prepared nodes. The tree's decision is set on the node right before the call: whether its update
   already ran in this frame and whether to paint. A clean visible node applies its own pending work
   inside `iterate()` right before it paints, and a component may still veto painting. Clean offscreen
   nodes receive no call, and their visible descendants are still reached through them.

A camera frame therefore does work for the visible nodes plus what changed, and a cheap flag check for
every node of the cached paint order; structural changes add one pass over the scope. Hooks that run
before painting read live visibility from current bounds; during painting `isVisible()` returns the
frame's decision.

A clean node prepares only when the tree reaches it: offscreen it receives no call at all, and visible it
prepares inside its own `iterate()`, after visibility was published and after its parent painted. Its
`willIterate()` is therefore not a place to poll external state. A change from outside the store calls
`performRender()` (connections: `updateGeometry()`), so the node prepares before publication. Bounds a node
changes while it prepares late still count: they are published in the next frame.

Painting does not change which branches are walked: a culled tree takes that decision from the node's preparation
(`prepareUpdate()`; for components, `shouldRenderChildren`) and ignores what `iterate()` returns. Structure that a node
changes while painting (for example children it adds or moves from `render()`) is painted from the next frame. A
component that changes `shouldRenderChildren` while painting requests one more frame, whose preparation applies it.

A component that must react to leaving the viewport, for example to hide an HTML overlay or release a
resource, defines `viewportChanged(inViewport)`. Only components that define it are tracked. It is called
once per change, after publication and before painting, also when an ancestor stops walking its branch;
it is not called on unmount. It is not called at mount for a component outside the viewport, and never in
a layer without culling: show the overlay from `render()` and hide or release it on
`viewportChanged(false)`.

A layer without culling counts every component as in the viewport: turning culling off tells components
it last told they left that they are back, turning it on tells offscreen ones that they left. Turning it
off also tells an offscreen component that was never notified, for example one mounted outside the
viewport, that it is in the viewport.

Connection batches do not depend on per-item visibility or on child traversal: connections are chunked by grid
cell and each chunk is skipped when its items' bounds are outside the viewport, and its items' `afterRender`
hooks run only for items in the viewport. Labels are drawn in a separate pass after all lines and arrows, each
culled by its own rectangle, and none while the connections component does not walk its children, see
[Batch Rendering](../connections/batch-rendering.md).

This coordination does not own a drawing context: layers and component render methods retain their
existing responsibilities.

### CoreComponent Class

`CoreComponent` is the base component class that:
- Implements the `ITree` interface
- Manages the tree structure for components
- Handles the creation, updating, and removal of child components
- Provides the basic update and render architecture

### Component Class

`Component` extends `CoreComponent` to add:
- State management
- Comprehensive lifecycle hooks
- Control flags for rendering optimization
- More fine-grained control over the rendering process

### Scheduler

The `Scheduler` orchestrates the rendering process by:
- Managing request animation frame (rAF) timing
- Traversing the component tree
- Triggering component iterations
- Providing global and component-level scheduling

## Rendering Pipeline

The rendering process follows these steps:

1. Component state/props update via `setState`/`setProps`
2. `performRender()` schedules an update through the `Scheduler`
3. On the next animation frame, `Scheduler` traverses the component tree
4. The tree's culling coordinator prepares new and requested components and their ancestors
5. The coordinator publishes viewport visibility, rechecking only what the camera move or changed bounds affect
6. `iterate()` updates and paints visible components; prepared offscreen components complete their update; clean offscreen nodes are skipped
7. The process repeats for each animation frame when changes occur

## Component Lifecycle

The rendering mechanism relies on component lifecycle methods to manage the rendering process. The lifecycle methods are documented in detail in [Component Lifecycle](../system/component-lifecycle.md).

Key integration points between the rendering system and component lifecycle:

- Components use `render()` to produce visual output
- Component trees are traversed in z-index order
- Visual output is coordinated through the `iterate()` method
- State/props changes trigger rendering through `performRender()`

See [Component Rendering and Lifecycle Integration](../system/component-rendering-lifecycle.md) for a comprehensive view of how these systems interact.

## State and Props Management

Components manage their state and props using a buffered approach:

1. When `setState` or `setProps` is called, changes are stored in a temporary buffer (`__data`)
2. The component schedules a render update via `performRender()`
3. On the next animation frame, the buffered changes are applied to the actual state/props during the `checkData()` method
4. Lifecycle callbacks like `propsChanged()` and `stateChanged()` are triggered as needed

This approach allows for batching multiple state/props updates into a single render cycle, improving performance.

For more details on this process, see [Component Lifecycle](../system/component-lifecycle.md).

## Z-Index Management

The component tree orders immediate drawing by `zIndex` and then by `renderOrder`. Retained scene elements
have their own [scene order](../system/scene.md#compareorder).

### Tier 1: zIndex — Component Type Priority

`zIndex` encodes the architectural importance of a component class. Different component types are assigned different base values:
- Blocks have a higher `DEFAULT_Z_INDEX` than connections
- Connections render above group backgrounds
- Within a tree, a component in a higher zIndex tier draws after a component in a lower tier

This value is set per component class in `graphConfig.ts` and changed via `updateZIndex()` (e.g., a `LegacyCanvasBlock` that is selected or dragged increments its zIndex to rise above its unselected peers; scene blocks rise in the scene instead, see below).

### Tier 2: renderOrder — Visual Stacking Within a Type

`renderOrder` determines stacking *within the same zIndex tier*. Tree assigns every child's order
when rebuilding its parent's sorted child cache, including children outside the viewport.

`Tree.updateZIndex()` moves a child between its parent's z-index groups; `updateChildZIndex()`
re-inserts it at the end of its current group. Group insertion order determines stacking within a tier.

This means drag-and-drop and selection automatically bring the interacted block to the front of its z-group without any extra bookkeeping.

### Scene components

The scene orders built-in connections and blocks by their effective bucket (base z-index plus the style's
`raise`), then by the owner's order. By default, a connection is in bucket 100 and a block is in bucket 200.
The theme raises a hovered or selected connection by one and raises a selected or dragged block by one.
The connection's shaft, arrow and labels draw together in that order. Anchors and scene children draw
within their block's position in the scene. A style can raise a connection above a block.

### Hit Testing

`HitTest.testHitBox()` sorts candidates topmost first with `graph.scene.compareOrder()`:
1. Components with a scene key (including built-in connections, blocks, anchors and scene children) by scene order;
2. Other components by `zIndex` (type priority), then by `renderOrder` (within-type visual stacking);
3. A component without a scene key against a scene component by its `zIndex` and the element's bucket. The
   component without a key wins an equal-bucket hit.

The first element of the returned array is the component the user most likely intended to interact with. A layer
component that must be hit above blocks needs a `zIndex` of at least 201.

### Summary

| Criterion | Controls | Set by |
|---|---|---|
| `zIndex` | Which component *type* wins | `updateZIndex()`, class constant |
| `renderOrder` | Which instance wins *within its type* | Scheduler traversal order + `updateChildZIndex()` |

## Integration with Animation

The rendering mechanism integrates with the browser's animation frame:

1. GlobalScheduler manages requestAnimationFrame
2. Component updates are scheduled within animation frames
3. Multiple schedulers can be registered with different priorities
4. The system aims to complete updates within the 16ms frame budget

## API Overview

### CoreComponent API

- `constructor(props, parent)` - Create a component instance
- `performRender()` - Schedule a render update
- `setContext(context)` - Update the context
- `prepareUpdate()` - Apply pending data and reconcile children; the tree calls it before painting for requested and new components
- `iterate()` - Run the component's frame: update unless the tree already prepared it, paint if the tree decided so and not vetoed
- `isInViewport()` - Read the tree's spatial visibility: the frame's decision while painting, current bounds otherwise
- `static create(props, options)` - Factory method
- `static mount(Component, props)` - Mount a component as root
- `static unmount(instance)` - Unmount a component

### Component API

- `setState(state)` - Update component state
- `setProps(props)` - Update component props
- Additional lifecycle hooks:
  - `willMount()` - Before first iteration
  - `willRender()` - Before rendering
  - `didRender()` - After rendering
  - `willIterate()` - Before iteration
  - `didIterate()` - After iteration
  - `willUpdateChildren()` - Before updating children
  - `didUpdateChildren()` - After updating children
  - `propsChanged(nextProps)` - When props change
  - `stateChanged(nextState)` - When state changes
  
  ## Related Documentation
  
  - [Component Lifecycle](../system/component-lifecycle.md) - In-depth details about component lifecycle methods
  - [Scheduler System](../system/scheduler-system.md) - Explanation of the scheduling and update system
  - [Component Rendering and Lifecycle Integration](../system/component-rendering-lifecycle.md) - Comprehensive guide showing how these systems work together
