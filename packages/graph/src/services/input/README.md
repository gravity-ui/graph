# Pointer input implementation

The [event model guide](../../../docs/system/event-model.md) describes the behavior handlers can rely on.

## Input and gesture lifetimes

- [`PointerInput.attach`](./PointerInput.ts) attaches scene hover, the root's touch policy and the DOM listeners to one lifetime. The root's bubbling `pointerdown` admits a press after checking the event's composed path. [`watchPointers`](./pointerStream.ts) shares a document capture stream with the drag executor, so accepted contacts still get moves and terminal samples outside the graph.
- [`PressSession`](./PressSession.ts) stores the native down event and a snapshot of the press point, target, route and relevant settings. `advance` checks coalesced samples to catch a threshold crossing even if the pointer came back before the browser delivered the move. Click eligibility can be lost independently of the drag phase.
- The physical press and its drag operation have separate abort controllers. A background pan can yield to pinch by aborting `dragLifetime` while keeping the first finger's `pressLifetime` active. [`PinchSession`](./PinchSession.ts) uses both latest contact samples and rebases its camera transform if the application moves the camera between updates.
- Each graph passes its private [event dispatcher](../events/GraphEventDispatcher.ts) to `PointerInput`. The dispatcher delivers a [`GraphEvent`](../events/GraphEvent.ts) along the saved route. Components own their subscriptions, and the event holds its delivery state through nested dispatch and `afterDispatch`. The session checks that the original model bindings still match. Drag claims are collected on the main route and resolved before the [drag executor](./dragSession.ts) starts.

### Capture ownership

The press route identifies the scene target. The drag executor owns the operation and hover. `PointerInput` supplies a capture callback bound to this attachment's root and document. The executor calls it only for an accepted drag on the dispatched trusted move with buttons down. The threshold sample itself may be coalesced. Failed acquisition aborts the press before any start callback.

Only the recognizer evaluates scene `lostpointercapture`. It ignores a transfer while the saved root still holds the matching ID. Another listener can take or release pending capture on the threshold move, before the root receives `gotpointercapture`. The browser may then omit `lostpointercapture` entirely. While the scene expects capture, the recognizer checks the saved root before each subsequent move or up. Loss aborts the press and its executor before either can deliver a release or commit a drop. Independent `startDrag` sessions perform their own loss check on the native element. Neither path attempts to reclaim a stolen pointer.

The pan-to-pinch transition enters navigation before aborting the pan. Its capture cleanup then follows the first physical press through pinch and any one-finger continuation. There is no release and recapture on the original child. A terminal release or cancellation frees only the capture the contact still owns. Hover retargeting uses the scene position on release, including a WebKit boundary leave over a replaced child.

### Press session states

```mermaid
stateDiagram-v2
    [*] --> Active: accepted pointerdown
    state Active {
        [*] --> pressed
        pressed --> held: touch or pen hold expires
        pressed --> dragging: crosses drag threshold
        pressed --> navigation: two touches pair
        dragging --> navigation: a camera pan or unowned drag yields to pinch
    }
    Active --> released: initiating contact released
    Active --> cancelled: press interrupted
    released --> [*]
    cancelled --> [*]
```

A release from `pressed` can activate a click if the pointer still qualifies. Entering `dragging` starts drag recognition. A tool claim or a default action can then start a separate drag operation. On a normal block drop, `release` precedes `block-drag-end`. When a pinch ends, the remaining contact can continue navigating.

## Single and double clicks

`PointerInput` passes eligible releases to [`ClickSequencer`](./ClickSequencer.ts), which compares the release time, position, pointer type, live target and click policy. Two taps can use different pointer IDs.

In exclusive mode, each pending single keeps its original release, route and point through the callback from `PointerInput`. A matching second release cancels that single and delivers `dblclick`. A release that starts a different pair confirms the preceding single while the new single is pending. A listener that stops the graph can then cancel the new single as part of teardown.

## Hover scheduling

- `SceneHover.resolveTarget` is the shared lookup for hover, press, and click validation. Hover schedules it for the latest pointer position. Press uses its native sample, and click validation reuses the release point after `release` listeners run.
- [`SceneHover`](./SceneHover.ts) retains the most recent mouse or pen position, any captured target, and one pending retarget request. A pointer move takes priority over a scene change, and a scene change takes priority over a camera-only request. The hit test runs at frame end or after the pending hit-box index update. Camera-only requests wait for a quiet camera frame.
- The rapid-motion heuristic measures cumulative path length in a 32 ms window, including reversals and coalesced samples. A step over 48 CSS pixels or a window path over 32 CSS pixels is fast. Fast motion clears hover and defers the next hit test until a ready frame after 60 ms of rest. At the minimalistic level any pointer motion clears hover, and `settings.input.minimalisticHoverDelayMs` sets the wait before the next hit test.
- Scene-level changes, capture release and unmounting the current target can schedule a retarget at the last pointer position. A hit-box index update lets a retarget that was already waiting for geometry finish.
- `forgetComponent` records the closest graph ancestor of an unmounted hover target as the old side of the next transition. The release path checks the final pointer position before dropping hover capture. `SceneHover` publishes the new target first, then `PointerInput` sends the leave and enter notifications in one signal batch.
- [`GraphScene.onLevelRenderHandover`](../scene/GraphScene.ts) takes a retarget hold for pending external views. `SceneHover` tracks holds until the renderer finishes or the hold expires. The current limit is three graph frames, so a renderer that never finishes cannot suspend hover indefinitely.
