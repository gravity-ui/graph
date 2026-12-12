# Connection Editing

## Overview

`ConnectionEditingLayer` from `@gravity-ui/graph-connection-editing` lets users create connections by drag and drop. It replaces the former `ConnectionLayer` and `PortConnectionLayer` of the core package and requires `@gravity-ui/graph` as a peer dependency. It ships no styles.

The layer only creates connections. Existing connections are rendered and hit-tested by the core.

## Usage

```typescript
import { Graph, layerConfig } from "@gravity-ui/graph";
import { ConnectionEditingLayer } from "@gravity-ui/graph-connection-editing";

// Via graph configuration
const graph = new Graph({
  settings: { useBlocksAnchors: true },
  layers: [layerConfig(ConnectionEditingLayer, { searchRadius: 20 })],
});

// Or dynamically
const layer = graph.addLayer(ConnectionEditingLayer, {});
layer.disable();
layer.enable();
```

In React, use `useLayer(graph, ConnectionEditingLayer, props)` from `@gravity-ui/graph-react`; props updates are applied with `setProps`.

## Sources and targets

A connection starts from the first match under the cursor:

1. **A connection port**: a port within `searchRadius` whose meta has `ConnectionEditingLayer.PortMetaKey` with `snappable: true`. While dragging, the endpoint snaps to the nearest connection port within `searchRadius`; the per-port `snapCondition` can reject it.
2. **An anchor**, when the `useBlocksAnchors` setting is on. It connects to an anchor of another block. Anchors are hit from the schematic level on: at the minimalistic level the block under the cursor is hit instead (see [Anchors](../components/anchors.md#drawing-and-lazy-creation)).
3. **A block**, while Shift is held. It connects to another block; the preview line starts at the press point.

Connection ports are also valid targets for anchor and block sources. Anchor connections are created in the OUT → IN direction, whichever end the drag started from. Use `canStart` to restrict sources, for example to connection ports only:

```typescript
graph.addLayer(ConnectionEditingLayer, {
  canStart: ({ sourcePort }) => {
    const meta = sourcePort.meta as Record<symbol, IPortConnectionMeta | undefined> | undefined;
    return Boolean(meta?.[ConnectionEditingLayer.PortMetaKey]?.snappable);
  },
});
```

An unhandled Escape cancels the drag. An HTML control can consume Escape with `preventDefault()` and leave the connection preview active.

### Anchor drag policy

With `captureAnchors` enabled, the layer vetoes default primary-button drag and pan in graph capture for a hit on an `Anchor` or subclass. A hidden anchor, a nearby port and a decorative child of a block do not reserve the block. The ordinary listener decides whether to claim a connection using the original press. Later listeners see `defaultPrevented` even for an accepted connection.

| Gesture | Result with the layer enabled |
| --- | --- |
| Drag an anchor, with or without Shift | The layer can claim a connection. A missing source, a `canStart` refusal or stopped delivery keeps the default veto. |
| Hold Ctrl, Meta or Alt at press, including with Shift | The connection tool declines. The protected anchor stays still. |
| Click an anchor or pan with the middle button | Normal selection or camera rules apply. |
| Drag a block body | Shift can start a connection. Alt can activate the duplication tool. Unclaimed Alt+Shift follows the default drag rules. |

A tool can claim the protected gesture explicitly. For a pan mode, claim in graph capture and stop propagation to keep ordinary listeners from proposing a connection. When two tools should compete, use [claim resolution](../system/event-model.md#competing-drag-claims). For example, restrict Shift connections to anchors with `canStart` if another tool needs Shift on block bodies.

Set `captureAnchors: false` to restore default movement when no claim wins. Allowed connections still work. A disabled or detached layer neither protects nor claims. Removing it after capture leaves the current veto in place and cancels any active connection.

### Port metadata

```typescript
import { ConnectionEditingLayer, type IPortConnectionMeta } from "@gravity-ui/graph-connection-editing";

const meta: IPortConnectionMeta = {
  snappable: true,
  // ctx: { sourcePort, targetPort, cursorPosition, distance }
  snapCondition: (ctx) => ctx.sourcePort.owner !== ctx.targetPort.owner,
};

// In a custom block component
this.updatePort(portId, { meta: { [ConnectionEditingLayer.PortMetaKey]: meta } });
```

`ConnectionEditingLayer.PortMetaKey` is `Symbol.for("PortConnectionLayer.PortMeta")`, the key used by the former `PortConnectionLayer`.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Turns connection creation on or off. `enable()` / `disable()` set it. |
| `canStart` | `({ sourcePort, sourceComponent, event }) => boolean` | — | Rejects sources. |
| `isConnectionAllowed` | `({ sourcePort, targetPort }) => boolean` | — | Rejects targets, including snapping candidates. A rejected target is treated as no target. |
| `searchRadius` | `number` | `20` | Port detection and snapping radius in world pixels. |
| `captureAnchors` | `boolean` | `true` | Vetoes default primary-button drag and pan on hit anchors while enabled. |
| `createIcon` | `TConnectionEditingIcon` | — | Icon at the cursor while there is no target. |
| `point` | `TConnectionEditingIcon` | — | Icon at the cursor while a target is hovered. |
| `drawLine` | `(start, end) => { path: Path2D; style: { color; width?; dash } }` | — | Custom preview line. `style.width` is in screen pixels. |
| `lineWidth` | `number` | `3` | Default preview line width in screen pixels. |
| `lineDash` | `number[]` | solid | Default preview line dash pattern. |

`TConnectionEditingIcon` is `{ path: string; width: number; height: number; viewWidth: number; viewHeight: number; fill?: string; stroke?: string }`, where `path` is an SVG path and `viewWidth` / `viewHeight` is its view box.

## Events

The events are typed on `graph.on` once the package is imported.

A connection is written in one of two `TConnection` addressing modes, never mixed:

- **Block mode**: both ends are a block's default point port or an anchor port. The connection has `sourceBlockId` / `targetBlockId` and, for anchors, `sourceAnchorId` / `targetAnchorId`.
- **Port mode**: at least one end is any other port (a custom component port, or a custom port on a block). The connection has `sourcePortId` / `targetPortId` only.

`connection-created` and the `connection-create-drop` that follows it use the same rule: in port mode their block and anchor IDs are `undefined`; use `sourcePort.id` / `targetPort.id`. In the other events (start, hover, a drop that creates nothing), the block and anchor IDs of an end are `undefined` when that end has no block address.

| Event | Event fields | `preventDefault()` |
|---|---|---|
| `connection-create-start` | `blockId`, `anchorId`, `sourcePort` | Skips the source highlight. |
| `connection-create-hover` | source/target block and anchor IDs, `sourcePort`, `targetPort?` (`undefined` when the endpoint leaves a target) | Skips the target highlight. |
| `connection-created` | source/target block and anchor IDs, `sourcePort`, `targetPort` | Does not add the connection to the store. |
| `connection-create-drop` | source/target IDs, `point`, `sourcePort`, `targetPort?`; fired when the initiating pointer is released, with or without a connection | — |
| `connection-create-cancel` | `sourcePort`, `targetPort`; fired on an unhandled Escape, when the source disappears, or when the layer is detached mid-drag | — |

```typescript
graph.on("connection-created", (event) => {
  event.preventDefault();
  const { sourceBlockId, sourceAnchorId, targetBlockId, targetAnchorId, sourcePort, targetPort } = event;
  if (sourceBlockId !== undefined && targetBlockId !== undefined) {
    // Block mode
    myModel.connect({ sourceBlockId, sourceAnchorId, targetBlockId, targetAnchorId });
  } else {
    // Port mode
    myModel.connect({ sourcePortId: sourcePort.id, targetPortId: targetPort.id });
  }
});

graph.on("connection-create-drop", ({ targetPort, point }) => {
  if (!targetPort) {
    // Dropped on empty space: for example, create a block at point.
  }
});
```
