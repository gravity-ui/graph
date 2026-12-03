# Pointer input implementation

The [event model guide](../../../docs/system/event-model.md) describes the behavior handlers can rely on.

## Input and gesture lifetimes

- [`PointerInput.attach`](./PointerInput.ts) attaches scene hover, the root's touch policy and the DOM listeners to one lifetime. The root's bubbling `pointerdown` admits a press after checking the event's composed path. [`watchPointers`](./pointerStream.ts) shares a document capture stream with the drag executor, so accepted contacts still get moves and terminal samples outside the graph.
- [`PressSession`](./PressSession.ts) stores the native down event and a snapshot of the press point, target, route and relevant settings. `advance` checks coalesced samples to catch a threshold crossing even if the pointer came back before the browser delivered the move. Click eligibility can be lost independently of the drag phase.
- The physical press and its drag operation have separate abort controllers. A background pan can yield to pinch by aborting `dragLifetime` while keeping the first finger's `pressLifetime` active. [`PinchSession`](./PinchSession.ts) uses both latest contact samples and rebases its camera transform if the application moves the camera between updates.
- Each graph passes its private [event dispatcher](../events/GraphEventDispatcher.ts) to `PointerInput`. The dispatcher delivers a [`GraphEvent`](../events/GraphEvent.ts) along the saved route. Components own their subscriptions, and the event holds its delivery state through nested dispatch and `afterDispatch`. The session checks that the original model bindings still match. Drag claims are collected on the main route and resolved before the [drag executor](./dragSession.ts) starts.

## Single and double clicks

`PointerInput.activate` runs after an eligible release. `lastClick` stores the previous release's timestamp, client position, pointer type, target, liveness check and policy. Pairing compares these release samples, including for taps that use different pointer IDs.

In exclusive mode, `pendingClick` stores the timer and the callback that closes over the original release, route and point. `takePendingClick` clears the timer and takes the callback. A matching second release discards that callback and sends `dblclick` directly. An incompatible eligible release delivers the previous single before the new window can deliver its own result.

## Hover scheduling

- `SceneHover.resolveTarget` is the shared lookup for hover, press, and click validation. Hover schedules it for the latest pointer position. Press uses its native sample, and click validation reuses the release point after `release` listeners run.
- [`SceneHover`](./SceneHover.ts) retains the most recent mouse or pen position, any captured target, and one pending retarget request. A pointer move takes priority over a scene change, and a scene change takes priority over a camera-only request. The hit test runs at frame end or after the pending hit-box index update. Camera-only requests wait for a quiet camera frame.
- The rapid-motion heuristic measures cumulative path length in a 32 ms window, including reversals and coalesced samples. A step over 48 CSS pixels or a window path over 32 CSS pixels is fast. Fast motion clears hover and defers the next hit test until a ready frame after 60 ms of rest. At the minimalistic level any pointer motion clears hover, and `minimalisticHoverDelayMs` sets the wait before the next hit test.
- Scene-level changes, capture release and unmounting the current target can schedule a retarget at the last pointer position. A hit-box index update lets a retarget that was already waiting for geometry finish.
- `forgetComponent` records the closest graph ancestor of an unmounted hover target as the old side of the next transition. The release path checks the final pointer position before dropping hover capture. `SceneHover` publishes the new target first, then `PointerInput` sends the leave and enter notifications in one signal batch.
- [`GraphScene.onLevelRenderHandover`](../scene/GraphScene.ts) takes a retarget hold for pending external views. `SceneHover` tracks holds until the renderer finishes or the hold expires. The current limit is three graph frames, so a renderer that never finishes cannot suspend hover indefinitely.
