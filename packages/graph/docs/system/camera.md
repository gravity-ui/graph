# Camera Service

This document describes the camera model in @gravity-ui/graph: how it transforms coordinates, how pan/zoom work, which API is available, and when to use optional viewport insets.

## Core ideas

- Camera defines a transform from world (graph) space to screen (canvas) space.
- Camera state consists of screen-space translation `(x, y)`, `scale`, and canvas dimensions `(width, height)`.
- Derived camera-space viewport (`relativeX/Y/Width/Height`) is computed from the full canvas size and is used in hit-testing, visibility checks, and canvas rendering.

## State

```ts
export type TCameraState = {
  x: number;              // screen-space camera X (translation)
  y: number;              // screen-space camera Y (translation)
  width: number;          // canvas width in CSS pixels
  height: number;         // canvas height in CSS pixels
  scale: number;          // zoom scale
  // Camera-space viewport derived from full canvas (ignores insets)
  relativeX: number;
  relativeY: number;
  relativeWidth: number;
  relativeHeight: number;
  // Optional UI focus area (screen-space paddings inside canvas)
  viewportInsets: { left: number; right: number; top: number; bottom: number };
  // Auto-panning mode enabled state
  autoPanningEnabled: boolean;
};
```

The configured zoom limits belong to `settings.camera`. Read them from `graph.rootStore.settings.asConfig.camera`
and update them with `graph.updateSettings({ camera: { scaleMin: 0.25, scaleMax: 4 } })`.
Zoom, pinch and fit-to-content use these bounds. Use `cameraService.set({ x, y, scale })` to restore an exact transform.

## Coordinate conversions

- `getRelative(n)` / `getRelativeXY(x, y)` – screen → camera space.
- `getAbsolute(n)` / `getAbsoluteXY(x, y)` – camera → screen space.
- `createCameraPoint(point, space = "world")` – captures a `CameraPoint` with exact
  `world` and `canvas` coordinates. Pass `"canvas"` for canvas-relative CSS input.
  Both fields are copied, canvas coordinates exclude DPR, and the pair describes
  the current camera state. Recreate it after pan/zoom. Hit testing consumes this
  prepared pair without calling the camera service.
- `applyToPoint(x, y)` / `applyToRect(x, y, w, h)` – legacy helpers that apply the camera transform with integer truncation.

## Camera control

- `set(newState)` – update camera state (emits `camera-change`, then commits to `$camera` if not prevented).
- `resize({ width, height })` – update canvas size preserving center.
- `move(dx, dy)` – pan by a delta in CSS pixels. Fractional deltas accumulate on both axes.
- `zoom(x, y, scale)` – zoom anchored to a screen-space point `(x, y)`.
- `getCameraRect()` – screen-space camera rect.
- `getCameraScale()` – scale value.
- `getCameraBlockScaleLevel(scale?)` – qualitative zoom tiers for switching rendering modes. The mapping is configurable via settings `getCameraBlockScaleLevel(graph, scale)` (default: `defaultGetCameraBlockScaleLevel` using `graphConstants.block.SCALES`).

### Custom block scale level resolver

> Consumers that need the current zoom tier should read `graph.scene.$level` (see [Scene](./scene.md)): it is the
> single level source, derived from `getCameraBlockScaleLevel`, the camera scale and the graph constants.

`getCameraBlockScaleLevel(graph, scale)` is useful when zoom tiers should depend on product logic, not only on zoom thresholds.

Example: force `Detailed` mode for very small graphs (where schematic/minimalistic rendering has little value), and keep the default behavior otherwise.

```ts
import {
  defaultGetCameraBlockScaleLevel,
  ECameraScaleLevel,
} from "@gravity-ui/graph";

const blocks = tinyGraphData.blocks;
const isTinyGraph = blocks.length <= 20;

const graph = new Graph(
  {
    blocks,
    connections: tinyGraphData.connections,
    settings: {
      getCameraBlockScaleLevel: (graph, scale) => {
        if (isTinyGraph) {
          return ECameraScaleLevel.Detailed;
        }
        return defaultGetCameraBlockScaleLevel(graph, scale);
      },
    },
  },
  rootEl,
);
```

### Wheel navigation

Scrolling with a mouse wheel or two fingers pans the camera. Hold Ctrl or Cmd while scrolling to zoom at the cursor. A trackpad pinch delivered as Ctrl+wheel also zooms. The default uses only the modifier keys, so pauses between wheel events preserve the action.

To let the previous heuristic distinguish wheel ticks from trackpad scrolling, install one resolver per graph:

```ts
import { createWheelIntentResolver } from "@gravity-ui/graph";

graph.updateSettings({ camera: { wheel: { resolveIntent: createWheelIntentResolver() } } });
```

The factory accepts `{ mouseWheelBehavior: "zoom" | "scroll" }` for events it classifies as mouse wheel ticks. See [Wheel intent resolution](./wheel-intent.md) for custom resolvers and debugging.

### Auto-panning

Auto-panning automatically moves the camera when the cursor is near viewport edges during drag operations. This feature is built into the camera system and activates automatically for block dragging, area selection, connection creation, and block duplication.

- `enableAutoPanning()` – enable auto-panning mode.
- `disableAutoPanning()` – disable auto-panning mode.
- `isAutoPanningEnabled()` – check if auto-panning is currently enabled.

**How it works:**
- When enabled, the camera monitors the dragging pointer’s position relative to viewport edges (respecting `viewportInsets`).
- If the cursor is within the threshold distance from any edge, the camera pans in the corresponding direction.

Configure the edge distance and speed through camera settings. Built-in edge scrolling requires `camera.navigation`.

```ts
graph.updateSettings({
  camera: {
    autoPan: {
      threshold: 50, // CSS pixels from the edge
      speed: 5,      // maximum CSS pixels per frame
    },
  },
});
```

**Example:**
```ts
// Enable auto-panning (typically called at drag start)
graph.cameraService.enableAutoPanning();

// ... user drags something near the edge, camera auto-pans ...

// Disable auto-panning (typically called at drag end)
graph.cameraService.disableAutoPanning();
```

## Viewports and fitting

- `getRelativeViewportRect(options?)`
  - Default: returns full camera-space viewport (ignores insets).
  - `{ respectInsets: true }`: returns camera-space viewport bounded by insets (visible area).
- `getVisibleCameraRect()` – screen-space visible rect that respects insets.
- `getScaleRelativeDimensions(width, height, { respectInsets })` – compute scale to fit a target rect.
- `getXYRelativeCenterDimensions(rect, scale, { respectInsets })` – compute camera `(x, y)` so the target rect is centered at given scale.

## Rendering, hit-testing, and HTML view

- Canvas rendering and hit-testing use the full camera-space viewport (`relative*`) for correctness and performance.
- HTML/React view switches at defined zoom tiers (`getCameraBlockScaleLevel`), which depend on `scale` independent of insets.

## Events and reactive state

Camera updates use the same **preventable default action** pattern as `block-change`:

1. **`camera-change` event** — emitted synchronously **before** commit. The fields of the **proposed** next `TCameraState` are available directly on the event, including `event.x`, `event.y` and `event.scale`. Listeners may call `event.preventDefault()` to cancel the update.
2. **`graph.$camera` signal** — holds the **committed** camera state. Updated only when the default action was not prevented.

### Choosing an API

| API | State | Use for |
|-----|-------|---------|
| `camera-change` event | **Proposed** (`event.x`, `event.y`, `event.scale`, …) | Intercept, validate, `preventDefault()`, log intent before commit |
| `graph.$camera` | **Committed** | Reactive subscriptions, React hooks, rendering, derived UI |
| `graph.cameraService` | **Committed** (via `getCameraState()`) | Imperative control: `move`, `zoom`, `set`, `resize`, `setViewportInsets` |

Outside event handlers, `$camera.value` and `cameraService.getCameraState()` refer to the same committed state. Inside a `camera-change` handler, the event carries the proposed state. The signal and service still hold the previous committed state until the default action runs.

### Why both event and signal?

Event listeners run in registration order **before** commit. If an early handler calls `preventDefault()`, later handlers still see the proposed camera coordinates on the event and may incorrectly update their own state unless they re-read committed values.

**Prefer `$camera` for rendering and side effects** (layers, React hooks, auto-panning sync). Subscribe via `Layer.onSignal(graph.$camera, …)` or `graph.$camera.subscribe()`.

**Keep `camera-change` for interception** — validation, logging, or cancelling a change before it is applied (same as `block-change`).

### Layer example

```typescript
protected onCameraChange(camera: TCameraState): void {
  // Runs synchronously on each commit. The graph presents the latest pose on its next draw.
  this.updateRuler(camera);
}
```

### React example

```typescript
import { useSignalLayoutEffect } from "@gravity-ui/graph-react";

useSignalLayoutEffect(() => {
  const camera = graph.$camera.value;
  // react to committed camera state
}, [graph]);
```

For imperative/event-based API (e.g. logging proposed state before commit), use `useGraphEvent(graph, "camera-change", …)`.

## Viewport insets (optional focus)

`viewportInsets` let the UI define a static focus frame inside the canvas (e.g., when a side panel overlays part of the canvas). Insets live in screen space and do not change the core camera geometry. Use them to modify user-visible centering/fitting only.

- Update: `setViewportInsets({ left, right, top, bottom }, { maintain?: "center" })`.
  - When `maintain: "center"` is passed, the same world point remains under the visible center after insets change.
  - If the second argument is omitted, the camera position is not adjusted to preserve the center.
- Read: `getViewportInsets()`.
- Fitting/centering with focus: pass `{ respectInsets: true }` to `getScaleRelativeDimensions` and `getXYRelativeCenterDimensions` (used by `zoomToRect`, `zoomToViewPort`).
- Ignored by low-level systems: background rendering and hit-test continue to use full viewport.

### Examples

```ts
// Side drawer overlays 300px on the left
camera.setViewportInsets({ left: 300 });
graph.api.zoomToViewPort({ padding: 24 }); // fits into visible area

// Remove focus
camera.setViewportInsets({ left: 0, right: 0, top: 0, bottom: 0 });

// Resize focus frame while keeping the visible center anchored to the same world point
camera.setViewportInsets({ left: 200, right: 100 }, { maintain: "center" });
```

For an interactive demo, see `stories/examples/viewportInsets/viewportInsets.stories.tsx`.
