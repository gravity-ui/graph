# Wheel intent resolution

The camera calls `settings.camera.wheel.resolveIntent(event)` with the native `WheelEvent`. `EWheelIntent.Pan` moves the viewport, `EWheelIntent.Zoom` changes scale around the cursor, and `EWheelIntent.PassThrough` leaves the event available to the host page. Two contacts on a touchscreen follow the [pointer gesture route](./event-model.md#two-finger-navigation).

With `settings.camera.navigation: false`, the camera leaves wheel events to the browser. Wheel zoom also requires a vertical delta. Tune `panSpeed`, `zoomSpeed`, `zoomStep` and `pinchZoomSpeed` under `settings.camera.wheel`.

Only the innermost graph under the pointer can consume the wheel. A nested graph can pass it through to the page even when the outer camera has navigation enabled. Textareas and selects retain native wheel behavior. For ordinary HTML scroll containers, a pan follows the scrollable axis, including native scroll chaining at its boundary. With the default resolver, a vertical wheel over a horizontal-only scroller pans the graph; Ctrl/Cmd + wheel zooms the graph. A custom HTML surface can keep native scrolling by stopping wheel propagation. A child that already called `preventDefault()` owns that event.

## Default resolver

`defaultResolveWheelIntent` returns zoom when Ctrl or Cmd is held, including trackpad pinch reported as Ctrl+wheel. All other wheel input pans. The same rule applies to pixel, line and page deltas, including the first event after a long frame. For pan, pixel deltas use CSS pixels, a line uses 16 CSS pixels, and a page uses the camera viewport width or height on the movement axis.

## Choosing a resolver

```ts
import { createWheelIntentResolver, defaultResolveWheelIntent, EWheelIntent } from "@gravity-ui/graph";

// Enable the previous heuristics, with zoom for mouse wheel ticks.
graph.updateSettings({ camera: { wheel: { resolveIntent: createWheelIntentResolver() } } });

// Or pan on ticks classified as mouse wheel input.
graph.updateSettings({
  camera: { wheel: { resolveIntent: createWheelIntentResolver({ mouseWheelBehavior: "scroll" }) } },
});

// An application can also define its own policy.
graph.updateSettings({ camera: { wheel: { resolveIntent: () => EWheelIntent.Zoom } } });

// Embedded viewer: scroll the host page with the wheel and zoom the graph with Ctrl/Cmd + wheel.
graph.updateSettings({
  camera: {
    wheel: {
      resolveIntent: (event) => event.ctrlKey || event.metaKey ? EWheelIntent.Zoom : EWheelIntent.PassThrough,
    },
  },
});

// Restore the modifier-based default.
graph.updateSettings({ camera: { wheel: { resolveIntent: defaultResolveWheelIntent } } });
```

These functions can also be passed in the constructor's `settings`. Create each heuristic resolver once per graph so it keeps that graph's wheel history.

## Heuristic resolver

`createWheelIntentResolver({ mouseWheelBehavior })` accepts `"zoom"` (default) or `"scroll"`. The option applies to events classified as mouse wheel ticks. Trackpads and smooth wheels can produce the same pixel deltas. The heuristic takes the time between handler calls into account, so a long frame can change the classification mid-swipe.

### I1 — Modifier zoom

Pixel-mode events with Ctrl or Cmd zoom, including pinch and the inertia tail of a modified scroll. The camera applies `camera.wheel.pinchZoomSpeed` to pixel-mode modifier zoom.

### I2 — Horizontal or diagonal movement

**Condition**: diagonal — both axes ≥ **2 px** (normalized), smaller axis ≥ **50%** of the larger (no Shift); **or** predominant horizontal — `|deltaX| ≥ 2` and `|deltaX| > |deltaY|`

**Intent**: Pan (`I2:horizontal-or-diagonal`)

Ignores small `deltaX` noise on predominantly vertical mouse wheel ticks (trackpad inertia may emit `deltaX=±1…3` alongside vertical scroll; integer trackpad is handled by I3 below).

---

### I3 — Integer trackpad (PIXEL mode)

**Condition**: `deltaMode === 0` + integer `deltaX`/`deltaY`, and either:

- both axes **< 20 px** (normalized peak), **or**
- previous event **< 38 ms** ago (rapid stream) with peak **≥ 20 px**

Horizontal/diagonal gestures are handled by I2 first.

**Intent**: Pan

| Timing | Rule id |
|--------|---------|
| Rapid stream (&lt; 38 ms since previous event) | `I3:integer-trackpad` |
| Not rapid (small ticks only) | `I3:integer-trackpad-slow` |

Isolated large integer PIXEL steps without legacy `wheelDelta` fall through to **I4** via `isDominantAxisLargeWheel`. Events with **legacy `wheelDelta(Y)` ≈ ±120** (Chromium mechanical mouse on Windows) skip **I3** entirely — including rapid streams (~33 ms apart). On Mac Chrome/YaBrowser, `wheelDelta ≈ 3 × deltaY` is **not** treated as legacy (trackpad and some mice share this shape).

---

### I4 — Mouse wheel

**Intent**: depends on `mouseWheelBehavior` (`"zoom"` → Zoom, `"scroll"` → Pan)

| Variant | Condition | Rule id |
|---------|-----------|---------|
| Classic step | LINE/PAGE mode, **or** fractional PIXEL with `\|deltaY\| ≥ 20 px` | `I4:mouse-wheel-step` |
| Large single-axis step | one normalized axis ≥ 50 px, other ~0 | `I4:large-step` |
| Slow fractional notch | slow, vertical-only, fractional PIXEL in **~3–5 px** band (e.g. Δy ≈ -4.000244) | `I4:fractional-mouse` |
| Burst smoothing | within **120 ms** after an I4 step, vertical-only fractional event | `I4-burst:smoothing` |

A vertical integer PIXEL step without a legacy wheel signal matches I4 at 50 px or more outside a rapid stream. Smaller ambiguous ticks can carry the previous intent.

---

### I3 — Rapid stream, small fractional delta (trackpad inertia)

**Condition**: previous event **< 38 ms** ago, `deltaMode === 0`, both normalized axes **< 20 px**, fractional (integer path uses I3 above)

**Intent**: Pan (`I3:rapid-small`) — unless inside a mouse burst window (`I4-burst:smoothing`).

---

### I5 — Sticky last intent

**Condition**: none of the rules above matched

**Intent**: carry forward `lastIntent` (`I5:last-intent`; initial default **Zoom**, aligned with default `mouseWheelBehavior`)

**Rapid stream sticky** (`I5:sticky-stream`): post-pass after the main chain. When the previous event was **< 38 ms** ago, the newly matched rule would **change** vertical intent, and the previous event was classified by a confident rule (I1–I4, not `I5:last-intent`), keep the prior intent. Pinch (I1) and horizontal/diagonal (I2) always override. Does not apply when the previous rule was `I5:last-intent` (allows trackpad inertia tail to establish pan after an ambiguous first tick).

---

## Debugging the heuristic

Open **Dev / WheelIntentProbe** in Storybook to see the raw wheel event, the rule that matched and the resulting camera action. To collect the same entries in an application:

```ts
import { enableWheelIntentDebug } from "@gravity-ui/graph";

enableWheelIntentDebug((entry) => console.log(entry.rule, entry.result, entry.input));
enableWheelIntentDebug(null); // Disable logging when finished.
```
