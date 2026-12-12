# Event model

## Event sources and subscriptions

Graph uses the same event system for scene input, component events and service events. Subscribe by name with `graph.on` or `component.on`. A layer can use `onGraphEvent`.

Each graph owns its graph subscriptions. Component subscriptions belong to the component. When a graph is unmounted, its subscriptions are removed and subscriptions on other graphs remain active.

- **Pointer input** produces events such as `press`, `click` and `pointerenter` from interaction with the scene.
- **Components and the graph model** publish events such as `block-change` and `blocks-selection-change` on the graph. A component also has lifecycle events such as `graph-component-change` and `graph-component-unmounted` on its component path.
- **Services** publish events through the same graph subscriptions. For example, the camera publishes `camera-change` before applying a proposed change, and the scene publishes `scene-state-change` as a lifecycle notification.

The event name determines its payload. The [event reference](./events.md) lists the available events and subscription options.

### Basic mouse and pointer events

| What the user does                                                                   | Graph event                                                                                                  |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Presses the primary or middle mouse button, touches the scene, or presses with a pen | `press`                                                                                                      |
| Releases an accepted press                                                           | `release`                                                                                                    |
| Completes a click or tap, or a qualifying pair                                       | `click`, `dblclick`                                                                                          |
| Moves the mouse or pen across a component boundary                                   | `pointerleave` and `pointerout` for the old target, then `pointerenter` and `pointerover` for the new target |
| Moves far enough to start a drag                                                     | `dragstart`. The chosen drag operation receives subsequent movement.                                         |
| Holds a finger or pen, or moves two fingers together or apart                        | `longpress` or `pinch`, respectively                                                                         |

Wheel and trackpad scroll input go through the [camera's wheel intent](./wheel-intent.md). Camera moves can in turn produce `camera-change`.

<a id="the-model-events-walk-up-the-component-tree"></a>

### Delivery order

`target` is the event's original recipient. `currentTarget` identifies the graph or component whose handler is running and returns to `null` after delivery. Handlers run synchronously once delivery begins. Within one phase on the same recipient, listeners run in subscription order. A notification such as `scene-state-change` can be scheduled for later delivery.

| Event                                                                  | Order of delivery                                                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Scene gesture such as `press`, `click`, `dragstart` or `pinch`         | Graph capture → target component → its interactive ancestors → ordinary graph listeners        |
| Hover such as `pointerenter` or `pointerleave`                         | Graph capture → ordinary graph listeners → target component → its `EventedComponent` ancestors |
| Event published on the graph such as `camera-change` or `block-change` | Graph capture → ordinary graph listeners                                                       |
| Component lifecycle event such as `graph-component-unmounted`          | Target component → its `EventedComponent` ancestors                                            |

Use `graph.on(name, handler, { capture: true })` to observe an event in graph capture. A gesture on the empty scene targets the graph directly. A gesture with a component target can also reach the component's parents. For example, a block's click listener can receive a click on its anchor and can check `event.target` if it only handles clicks on the block itself.

### Controlling delivery and default actions

| What you want to stop                         | Method                                                                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delivery to later recipients or phases        | Call `stopPropagation()` in the current handler. The other listeners for the current recipient and phase still run.                                                                             |
| The action associated with a cancelable event | Call `preventDefault()` in the current handler. For example, it can skip click selection, veto a proposed camera change or, when called by a graph hover listener, skip delivery to components. |

`stopPropagation()` leaves the default action eligible. Lifecycle notifications such as `scene-state-change` and `graph-component-unmounted` have `cancelable: false`. Their handlers can still stop further delivery. Both methods work during synchronous delivery.

### Observing completed delivery

Use `graph.on(name, handler, { afterDispatch: true })` to observe the outcome of event delivery. For example, a menu layer can check `event.defaultPrevented` after the hovered component has had a chance to prevent the event.

The handler receives the same event object, with its final `defaultPrevented` and `propagationStopped` flags, even when the main route was stopped early. During this callback, `currentTarget` is the graph. The decision window has closed, so calls to `preventDefault()`, `stopPropagation()` or `dragstart.claim()` have no effect on the event.

Completed delivery means the event's handlers have finished. The graph can apply a default action afterward. Use the relevant state signal to react to an applied change, for example `graph.$camera` for the committed camera position.

## Pointer gestures

### One-pointer gestures

When you press the scene with one finger, a pen tip or the primary mouse button, the graph sends `press` as soon as the pointer goes down. On normal release, it sends `release` to the original target if that target is still live. These examples use the [default settings](./graph-settings.md#graph-settings-configuration).

| What you do                                                                                 | Events you receive                                                                                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Tap or click and release on the same target, staying within 3 CSS pixels of the press point | `press → release → click` with the default click policy                                                |
| Move at least 5 CSS pixels before lifting in editor mode                                    | `press → dragstart → release`. The component, camera or a tool can handle the drag.                    |
| Hold a finger or pen for 500 ms within 3 CSS pixels of the press point, then lift           | `press → longpress → release`. The graph sends `longpress` once, while the pointer is still down.      |
| Move 4 CSS pixels before the hold fires, then lift                                          | `press → release`. The movement has exceeded the tap tolerance, and the drag threshold is still ahead. |

A touch or pen can become a `longpress` while it stays within `clickTolerance` for `longPressDuration` on a live target. A second contact or an interruption ends the wait. `longpress` carries the original `pointerdown`. Holding a mouse button keeps ordinary click and drag available.

With the default touch settings and camera navigation enabled, swiping an unselected block pans the camera. Once a tap selects the block, the next touch can drag it. See [touch drag settings](./graph-settings.md#dragging-selected-blocks-on-touch) for overrides.

### Activation

The graph checks for a pair when the second pointer is released. Both taps or clicks must qualify on their own and use the same pointer type and live target. With the defaults, the two releases can be up to 350 ms and 12 CSS pixels apart (`doubleClickInterval` and `doubleClickDistance`). Two taps can have different pointer IDs.

| `settings.input.clickPolicy`  | One tap or click                                        | A qualifying pair                                              |
| ----------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
| `"immediate"` (default) | `press → release → click`                               | `press → release → click → press → release → click → dblclick` |
| `"exclusive"`           | `press → release`, then `click` when the window expires | `press → release → press → release → dblclick`                 |

In `"exclusive"` mode, a qualifying tap on a different block confirms the first click and starts a new window for the second. A delayed click uses its original target, point and scene level. Removing the target or detaching the graph discards the pending click. `click` and `dblclick` carry the native release event that produced them.

**Selection follows `click`.** The nearest interactive component on the original path that handles selection runs its default action after the click handlers. A background click clears selection. `click.preventDefault()` skips that change. In `"exclusive"` mode a single click waits along with its selection action, and a double-click leaves the existing selection intact.

### Presses and drags

Use `gesture.target` for the scene component and `gesture.point` for the current coordinates. The graph keeps the path and model bindings from the press. `dragstart.pressEvent` carries the initiating button and modifiers. `gesture.event` carries a native sample whose DOM target can change during capture or through a shadow boundary.

Once an operation wins, the graph root captures the mouse, pen or editor-mode touch before the first drag callback. Reordering or replacing a card's HTML keeps the drag alive. The browser may target subsequent native events, including its click, at the root. Taps, pending presses and gestures with no action keep the browser's normal capture behavior. A separate [native surface](./drag-system.md#dragservicestartdrag) keeps its own capture element.

| Intent | Handler |
| --- | --- |
| Suppress drag recognition for a press | Call `press.preventDefault()`. A tap can still activate. |
| Reserve a region against default movement, while allowing tools | Call `dragstart.preventDefault()` in graph capture. This veto covers default pan too. |
| Keep a gesture local | Call `stopPropagation()`. Remaining listeners on this recipient in this phase can still run. Default actions and earlier claims survive. |
| Own a scene drag | Submit `dragstart.claim()` synchronously. Start changes only in the winning operation's `start`. |
| Suppress a click on release | Call `release.preventDefault()`. An active drag can still finish. |

`afterDispatch` observes the final delivery flags before the graph chooses an operation or applies a click default. A direct `graph.emit` does not simulate physical input.

```ts
graph.on("press", (gesture) => {
  if (editor.isEditing) gesture.preventDefault();
});
block.on("dragstart", (gesture) => {
  if (gesture.target !== block) return;
  gesture.claim({
    owner: "block tool",
    start: (_event, world) => beginPreview(world),
    move: (_event, world) => updatePreview(world),
    end: (_event, world) => commitPreview(world),
    cancel: () => discardPreview(),
  });
});
```

At `dragstart`, the winning claimant receives the press position, the move that reached `dragThreshold`, subsequent moves and either `end` or `cancel`. With no claim, the graph can drag the nearest draggable component or pan the camera. During a captured drag the start target remains hovered. When it ends, hover follows the pointer again.

Unclaimed combinations such as Alt+Shift follow the default drag rules. An application can reserve a combination by calling `preventDefault()` on `dragstart`. A tool claim can still take ownership of that gesture.

A component can show pressed feedback until the physical press ends. Its `signal` aborts on release, pointer cancellation, Escape, or teardown, including when an in-flight drag is cancelled by detaching the graph.

```ts
block.on("press", ({ signal }) => {
  if (signal.aborted) return;
  setPressed(true);
  signal.addEventListener("abort", () => setPressed(false), { once: true });
});
```

If a target or participating entity disappears during a drag, the operation cancels. Reusing the same view for a different entity also cancels it.

A claimed drag commits through `end` on normal completion. Cancelling it through the returned handle, the layer lifetime, or `graph.dragService.cancel()` calls its optional `cancel` callback. A connection tool can still look up its drop port independently of hover.

`graph.dragService.cancel()` cancels component drags, claims and operations created by `startDrag()`. It also suppresses drag starts for pending presses. An active background camera pan or pinch has its own lifetime. Escape, pointer cancellation, loss of pointer capture, window blur, a hidden document or stopping the graph interrupts navigation. To reserve navigation for a tool from the outset, veto `press` or `pinch` start.

On normal release the graph delivers `release`, aborts `press.signal` and checks the original bindings again before the drop. Removing the source in a release listener cancels the operation. The signal ends on both success and interruption. Use the [owner's outcome](./drag-system.md#observing-an-outcome) to decide whether to save changes.

An unhandled Escape reaching the document interrupts the physical press. Before the threshold it discards the hold timer and future activation, including pending exclusive clicks. There is no later graph `release` for that press. A control that consumes Escape keeps control of the key. Service-wide drag cancellation alone leaves an eligible click possible.

#### Competing drag claims

The graph chooses an operation after `dragstart` delivery. Under the built-in rule, if all active claims came from components on the press route, a single claim from the component closest to the target wins. If the conflict remains unresolved, the graph suppresses the drag, including its default action, and logs a warning.

Set `settings.input.resolveDragClaimConflict` to decide among competing claims from your application's tools. The resolver runs synchronously when at least two active claims remain. Return one of the supplied claims to start it, `null` to suppress the drag, or `undefined` to apply the built-in rule to the remaining active claims.

If the resolver throws, the graph reports the error and suppresses the drag. The physical press still ends normally on release or cancellation.

```ts
graph.updateSettings({
  input: {
    resolveDragClaimConflict(event, claims) {
      const tool = event.pressEvent.shiftKey && layoutMode ? groupTransfer : connectionEditing;
      return claims.find((claim) => claim.claimant === tool);
    },
  },
});
```

Each claim includes its diagnostic `owner` name, its delivery `recipient` and `phase`, and the optional `claimant` supplied by the tool. A tool can pass `claimant: this` with its operation so the application can distinguish two instances of the same tool. The graph checks that the chosen claim and the drag session are still active before starting the operation.

### Two-finger navigation

The default `settings.input.touchPolicy` is `"editor"`. With `settings.camera.navigation` enabled, a swipe on the background pans the camera and two fingers can pan and zoom. Disabling camera navigation keeps component dragging and pinch event delivery available to tools. For an embedded graph that should let the host page scroll and zoom, set `settings.input.touchPolicy` to `"page"` before contact. Both policies support taps and holds. In editor mode, a swipe that starts on the scene stays with the graph when it crosses the edge. A swipe that starts on the surrounding page stays with the page.

In `"page"` mode, the graph leaves the host's CSS `touch-action` in effect. The first touch on the scene emits `press`. A second touch cancels a pending tap or hold, and the graph skips touch `dragstart` and `pinch`. When the browser takes over for scrolling or zooming, a native `pointercancel` aborts the press signal without a graph `release`. If the browser delivers `pointerup` after a drag, the graph emits `release` and skips the click.

An embedded editor can offer an “Edit graph” button that switches to `"editor"` before the next gesture. Switching on the second finger cannot reclaim a gesture the browser already owns. See [how browsers determine touch behavior](https://www.w3.org/TR/pointerevents3/#determining-supported-direct-manipulation-behavior).

```ts
block.on("pinch", ({ phase, point, distance, preventDefault }) => {
  if (phase === "start") preventDefault();
  updateWidgetGesture(phase, point.canvas, distance);
});
```

A second finger can join a pending touch or a background camera pan. The graph sends `pinch` with `phase: "start"`, then `"update"` as the fingers move. The nearest interactive component shared by both touch paths receives these events. The graph itself is the target when the paths have no shared interactive component. Each event carries both pointers in down order, their midpoint as `point`, and their separation in CSS pixels as `distance`.

When either finger lifts, the graph sends `pinch` with `phase: "end"` before `release` for that finger. The remaining finger can keep panning from its current position when camera navigation is enabled for the gesture. If the target is removed or its view is reused for another entity, the surviving route receives one `"cancel"` and both contacts stop. A pinch targeted at the graph can continue when an individual touched block disappears.

Calling `preventDefault()` on `"start"` lets a tool handle navigation for the gesture. Otherwise, when camera navigation is enabled, the camera pans and zooms after `"update"` handlers and continues from any camera position the application sets during the gesture. If a port or block already owns the drag, its initiating contact keeps control. A third finger or a mixed pen and touch pair cannot take over.

## Hover

`graph.input.$hoveredComponent` publishes the current scene component. Mouse and pen move it. The old target receives `pointerleave` and `pointerout`, then the new target receives `pointerenter` and `pointerover`. Subscribe through `graph.on` or `component.on`. The event’s `target` is the side receiving the notification and `relatedTarget` is the opposite side, or undefined for the background or outside. `pointerPressed` describes the button state. A physical transition carries `cause: "pointer"` and `sourceEvent`. A transition without pointer movement carries `cause: "scene"` with no physical sample.

During rapid motion or movement on the minimalistic level, hover clears and resumes when the pointer settles. Set `settings.input.minimalisticHoverDelayMs` to adjust how long the pointer must rest before the next hover hit test on that level. The default is 60 ms. Presses still use their own positions, and a connection tool can still look up its drop port.

**Hover can change while the pointer is still.** Hover refreshes when the camera moves, the scene level changes, a captured pointer is released, or the hovered component unmounts. Set `settings.input.retargetHoverOnCameraChange` to `false` to opt out of camera-driven refreshes. When a hovered child unmounts, its nearest remaining graph ancestor can receive the leave event. A component that mounts, moves or changes visibility is picked up on the next hover refresh.

An external renderer can report a [level handover](../components/block-component.md#the-handover-to-html). The graph can keep the current hover briefly while the new views become ready.

### Hover styles

`hoveredTag` is a styling tool that components put on themselves (`setHoveredTag`). The library `Block` does it while
the pointer is on it or on a descendant. `Anchor`, connections and groups do it while they are the target. No library
code reads a tag to decide behaviour. Moving between a block and its anchor keeps the block highlighted. A graph
`pointerenter` or `pointerleave` handler that calls `preventDefault()` keeps
that event from the components, so a component that writes `hoveredTag` from it keeps its old tag: a prevented
`pointerleave` leaves the block or anchor tagged.

## Input ownership

The graph follows accepted presses even when the pointer leaves the graph. Releasing outside the graph or over a newly opened HTML control ends the press without a click. A click requires both the release surface and the scene hit to belong to the original target.

The browser handles native clicks, keyboard activation and HTML controls. A native `click` from Enter or Space on a button stays with that control, as do presses on associated HTML labels and controls inside an open shadow root. Use a control's native `click` handler for its action and stop `pointerdown` at the control to keep the graph from starting a gesture there.

A widget with a closed shadow root can keep presses on its internal controls by stopping `pointerdown` before it reaches the graph. If the widget opens over an existing scene press, the graph can hit-test only the widget host on release. When the host is an ordinary scene element, an internal button under the pointer can still result in a scene click. An application that opens such an overlay can call `preventDefault()` on the graph's `release` for that press to suppress activation.

The graph stylesheet suppresses native text selection on the scene surface. Text fields and editable HTML inside the graph retain native selection.

## Hit targets

### Transparent components

`static transparentToEvents = true` lets pointer events pass through a component that has a hit box: the pointer's
target, its hover events, the cursor and `graph.getElementOverPoint()` skip it for the component under it. Its hit box
stays: it counts in the usable rect, and `getElementsOverPoint()` and `getElementsOverRect()` return it. See
[Transparent components](../components/canvas-graph-component.md#transparent-components).

### Hit levels

A scene component is hit on the levels where it is shown:

- an element owner (a block) on every level;
- a child (an anchor, a child component) on the levels its look is drawn on, and wherever its block is shown outside
  the scene (at the detailed level while an HTML view holds the block, on every level after `setRenderDelegated(true)`);
- a child without a look only on the levels its class declares.

`static hitLevels` on a class overrides this rule for each of its components, a block included: its components are
hit on the declared levels only, even while an HTML view holds the block. `getElementOverPoint()`,
`getElementsOverPoint()` and `getElementsOverRect()` leave out what the level does not hit.

**Hidden components.** A scene component hidden for a reason other than the handover (`setVisibility(false, …)`, a
collapsed group, an `isSceneHidden()` override) is a barrier for its descendants: none of them is hit, on any level,
as under `display: none` in the DOM. A hidden child is not hit either. A hidden element owner (a block) is not hit
once its hit box is removed: `setVisibility(false, { removeHitbox: true })` removes it, and so does a collapsed group
(`setHiddenBlock`). With `removeHitbox: false` the owner keeps its hit box and stays a target. The handover is no such
reason: a block held by an HTML view or delegated with `setRenderDelegated(true)` is hit, and so are its children.
