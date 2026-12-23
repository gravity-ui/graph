# Migrating custom components in Graph v2

The scene now owns mounting, input registration, scheduling and teardown. Each component owns its
local state and describes its children. The model still owns graph data. Keep using `settings.blockComponents`,
`graph.setEntities` (or the React `setEntities` callback) and `graph.api.updateBlock` to work with graph data.

## Public API changes

| Earlier API | Use now |
| --- | --- |
| `CoreComponent`, `EventedComponent`, `SceneComponent` and the component tree | Extend `Component<Props, State>`. Extend `GraphComponent` for the graph, camera, ports or theme. Use `Layer` for a tool with its own canvas or DOM. |
| `Component.mount/update/unmount` | For standalone use, call `scene.mount(MyView.create(props))`, `scene.flush()` and `scene.unmount(view)` on a `new Scene()`. Graph drives these steps for registered entities. |
| `LegacyCanvasBlock`, `render()` and the immediate/retained switch | Return local primitives from `minimalistic`, `schematic` or `detailed`. Keep imperative drawing in a layer. |
| `CanvasBlock<Data, Props>` and block fields in `this.state` | `Block<Data, LocalState, Props>` (`CanvasBlock` is an alias). Read committed data from `this.model` and the stable live binding from `this.connectedState`. |
| `TGraphComponentProps` and `TBlockComponentState` | Extend `ComponentProps` with custom fields. Use `TBlock` for block data and a separate type for local state. |
| `ComponentProps<typeof View>` | Use `ConstructorParameters<typeof View>[0]` for the concrete constructor's props. |
| `EventedComponentEvents` and `TComponentMode` | Use `ComponentEvents`. Scene components have one lifecycle and no mode switch. |
| `willMount`, `stateChanged`, `propsChanged` and manual cleanup of scene entries | Initialize in `onMount`. React to a committed change in `didUpdate(previous)`. Return cleanup from `onMount` or implement `onUnmount`. |
| `AnchorState`, `blockState.getAnchorById(id)` | `blockState.getAnchorData(id)` for data, `block.getAnchorPort(id)` for the endpoint and `block.getAnchor(id)` for the optional live instance. |
| `useBlockAnchorState` | Use `useBlockAnchorData` for data, `useBlockAnchorView` for a live binding or `useBlockAnchorPosition` to position a DOM element. |
| Selection or hover mirrored into local state | Use styles with `selectedTag` or `hoveredTag`. Read `isSelected()` on a block or connection and `blockState.isAnchorSelected(id)` for an anchor. |

The old static mount helpers, lifecycle overrides and local model fields require source changes.
Upgrade plugins and React bindings together with the core package. In a layer, call
`this.mountComponent(View.create(props))` in `afterInit()`. The layer releases that root on detach.
The layer can keep its own drawing and input lifecycle. See the [marker example](../system/scene.md#add-an-element-to-the-scene).

## Port a block

```ts
import { Anchor, Block, Component, type TAnchor, type TBlock } from "@gravity-ui/graph";

class Status extends Component<{ label: string }> {
  protected override schematic() {
    return [{ kind: "rect" as const, x: 8, y: 8, width: 10, height: 10,
      fill: this.props.label ? "#087f5b" : "#aaa" }];
  }
}

class Socket extends Anchor<{ size: number }> {}

class Operation extends Block<TBlock, { compact: boolean }> {
  public override state = { compact: false };

  public toggleCompact() {
    this.setState(previous => ({ compact: !previous.compact }));
  }

  public override getAnchorPosition(anchor: TAnchor) {
    return { x: anchor.type === "OUT" ? this.model.width : 0, y: 24 + (anchor.index ?? 0) * 20 };
  }

  protected override describeAnchor() {
    return Socket.create({ size: this.state.compact ? 12 : 18 });
  }

  protected override updateChildren() {
    return this.state.compact ? [] : [Status.create({ label: this.model.name }, { key: "status" })];
  }
}

export const settings = { blockComponents: { operation: Operation } };
```

Use `is: "operation"` on the block. The block owns the sockets by local anchor ID. Return only the
additional children from `updateChildren()`. A stable key and class preserve a local instance and its
state. Returning a different class replaces it. Pass the complete props on each description. Omitted
props disappear on the next commit.

Use functional state patches when a later update depends on an earlier one. The runtime applies pending
props, state and model changes together. Read `previous.model` and `this.model` in `didUpdate`. Publish
new objects for changed nested data so the previous snapshot stays usable. An optional
`shouldUpdateChildren(previous, next)` can skip describing unchanged children. Compare every input the
description reads. Children can still update their own state independently. For geometry that depends on
a tag, declare the dependency on the component, for example `static override geometryTags = [selectedTag]`.
Style-only selection needs no local state update.

## Choose when to create anchors

Omit `lod` to keep lazy anchor creation. The block computes its port positions before an anchor view
exists, so connections can be routed immediately. Ordinary local children without `lod` mount and
prepare with their owner.

To run a socket's `onMount` early, return
`Socket.create({ size: 18 }, { lod: ["schematic", "detailed"] })`. This allocates the instance with
its owner and runs its logic, even offscreen. The scene defers the initial drawing and hit registration
until the viewport and level admit it. This trades more startup work and retained memory for less
work on first entry. The same option works for local children.

- `lod: []` keeps logic only. It creates no drawing or hit target.
- The allowed levels restrict the child's own drawing and hit levels. They cannot add a missing look.
- `isMounted()` reports lifetime. `isPresented` accounts for the current level and hidden ancestors. A prepared
  view can stay allocated across zoom and pan. Test the actual pointer target when checking interaction.
- Put snapping metadata on the port in the block if it must be available before a lazy child mounts.
  Use the anchor's `onMount` and `this.port.updatePort(...)` for behavior tied to that instance.

Resolve the current anchor through its owner after removal, class changes and model replacement. For
HTML, `GraphBlockAnchor` and the view hooks follow the live instance and use the port before it exists.
Call `view.invoke(...)` for an action that requires the current instance.

## Run the examples

In Storybook, open [OperationLod](../../../../apps/storybook/src/stories/canvas/sceneInteraction/OperationLod.tsx)
for a block with custom sockets and a button. The two
[Playground examples](../../../../apps/storybook/src/stories/Playground/DensePlayground.stories.tsx)
offer 1,000 or 10,000 blocks. Use Controls to choose Canvas2D or WebGL and compare ports only, lazy
anchors, `options.lod` and immediate creation. Changing the anchor strategy creates a fresh graph.
