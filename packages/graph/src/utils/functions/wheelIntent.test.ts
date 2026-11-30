import {
  EWheelIntent,
  WHEEL_INTENT_RULE,
  createWheelIntentResolver,
  enableWheelIntentDebug,
  isI3WheelIntentRule,
  isPinchZoomGesture,
} from "./wheelIntent";
import type { TWheelIntentDebugEntry } from "./wheelIntent";

function makeWheelEvent(
  overrides: Partial<{
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
  }> = {}
): WheelEvent {
  return new WheelEvent("wheel", {
    deltaX: 0,
    deltaY: -10,
    deltaMode: WheelEvent.DOM_DELTA_PIXEL,
    ...overrides,
  });
}

/** Mac Chrome/YaBrowser trackpad: integer PIXEL deltaY + wheelDeltaY ≈ ∓3 × deltaY. */
function makeMacChromeTrackpadWheelEvent(
  overrides: Partial<{
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
  }> = {}
): WheelEvent {
  const deltaY = overrides.deltaY ?? 10;
  const event = makeWheelEvent({ deltaY, ...overrides });
  const legacyDelta = -deltaY * 3;
  Object.defineProperty(event, "wheelDelta", { configurable: true, value: legacyDelta });
  Object.defineProperty(event, "wheelDeltaY", { configurable: true, value: legacyDelta });
  Object.defineProperty(event, "wheelDeltaX", {
    configurable: true,
    value: (overrides.deltaX ?? 0) > 0 ? -(overrides.deltaX ?? 0) * 3 : 0,
  });
  return event;
}

/** Chromium/Edge on Windows: integer PIXEL deltaY + legacy wheelDeltaY ≈ ∓120. */
function makeChromiumMouseWheelEvent(
  overrides: Partial<{
    deltaX: number;
    deltaY: number;
    deltaMode: number;
  }> = {}
): WheelEvent {
  const deltaY = overrides.deltaY ?? 100;
  const event = makeWheelEvent({ deltaY, ...overrides });
  const legacyDelta = deltaY > 0 ? -120 : 120;
  Object.defineProperty(event, "wheelDelta", { configurable: true, value: legacyDelta });
  Object.defineProperty(event, "wheelDeltaY", { configurable: true, value: legacyDelta });
  return event;
}

describe("createWheelIntentResolver", () => {
  let nowMs = 0;

  beforeEach(() => {
    nowMs = 0;
    jest.spyOn(performance, "now").mockImplementation(() => nowMs);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    enableWheelIntentDebug(null);
  });

  function advanceMs(ms: number): void {
    nowMs += ms;
  }

  it("slow large integer PIXEL step follows mouseWheelBehavior (Chromium/Windows mouse)", () => {
    const resolver = createWheelIntentResolver();

    expect(resolver(makeChromiumMouseWheelEvent({ deltaY: 100 }))).toBe(EWheelIntent.Zoom);
    const scroll = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });
    expect(scroll(makeChromiumMouseWheelEvent({ deltaY: 100 }))).toBe(EWheelIntent.Pan);
  });

  it("Chromium mouse rapid stream with wheelDelta ±120 stays zoom (Windows log repro)", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();
    const tick = (): EWheelIntent => resolver(makeChromiumMouseWheelEvent({ deltaY: 100 }));

    expect(tick()).toBe(EWheelIntent.Zoom);
    advanceMs(33);
    expect(tick()).toBe(EWheelIntent.Zoom);
    advanceMs(33);
    expect(tick()).toBe(EWheelIntent.Zoom);
    advanceMs(33);
    expect(tick()).toBe(EWheelIntent.Zoom);

    expect(entries.every((entry) => entry.rule === WHEEL_INTENT_RULE.I4_MOUSE_WHEEL_STEP)).toBe(true);
    expect(entries.every((entry) => entry.result === EWheelIntent.Zoom)).toBe(true);
    expect(entries.every((entry) => entry.signals.hasLegacyMouseWheelDelta)).toBe(true);
  });

  it("small integer PIXEL scroll stays pan (trackpad ticks)", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: 1 }));
    expect(resolver(makeWheelEvent({ deltaY: 11 }))).toBe(EWheelIntent.Pan);
    expect(resolver(makeWheelEvent({ deltaY: 20 }))).toBe(EWheelIntent.Pan);
    expect(resolver(makeWheelEvent({ deltaY: -1 }))).toBe(EWheelIntent.Pan);
    expect(resolver(makeWheelEvent({ deltaY: -11 }))).toBe(EWheelIntent.Pan);
    expect(resolver(makeWheelEvent({ deltaY: -20 }))).toBe(EWheelIntent.Pan);
  });

  it("large integer PIXEL scroll stays pan inside a rapid stream (trackpad)", () => {
    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    resolver(makeWheelEvent({ deltaY: -13 }));
    advanceMs(16);
    expect(resolver(makeWheelEvent({ deltaY: -100 }))).toBe(EWheelIntent.Pan);
  });

  it("Mac Chrome fast trackpad swipe stays pan despite linear wheelDelta (YaBrowser log repro)", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();
    const tick = (deltaY: number, deltaX = 0): EWheelIntent =>
      resolver(makeMacChromeTrackpadWheelEvent({ deltaY, deltaX }));

    nowMs = 1000;
    expect(tick(5)).toBe(EWheelIntent.Pan);
    advanceMs(32);
    expect(tick(313, 4)).toBe(EWheelIntent.Pan);
    advanceMs(8);
    expect(tick(70)).toBe(EWheelIntent.Pan);
    advanceMs(8);
    expect(tick(450)).toBe(EWheelIntent.Pan);
    advanceMs(8);
    expect(tick(34)).toBe(EWheelIntent.Pan);
    advanceMs(8);
    expect(tick(86)).toBe(EWheelIntent.Pan);
    advanceMs(8);
    expect(tick(1)).toBe(EWheelIntent.Pan);

    expect(entries.every((entry) => entry.result === EWheelIntent.Pan)).toBe(true);
    expect(entries.every((entry) => isI3WheelIntentRule(entry.rule))).toBe(true);
    expect(entries.every((entry) => entry.signals.hasLegacyMouseWheelDelta === false)).toBe(true);
  });

  it("rapid stream keeps prior intent when heuristics would flip (I5:sticky-stream)", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    expect(resolver(makeWheelEvent({ deltaY: -13 }))).toBe(EWheelIntent.Pan);
    advanceMs(16);
    expect(resolver(makeChromiumMouseWheelEvent({ deltaY: 100 }))).toBe(EWheelIntent.Pan);
    advanceMs(16);
    expect(resolver(makeWheelEvent({ deltaY: -13 }))).toBe(EWheelIntent.Pan);

    expect(entries[1]?.rule).toBe(WHEEL_INTENT_RULE.I5_STICKY_STREAM);
    expect(entries.every((entry) => entry.result === EWheelIntent.Pan)).toBe(true);
  });

  it("rapid stream sticky yields after pause longer than RAPID_STREAM_MS", () => {
    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    expect(resolver(makeWheelEvent({ deltaY: -13 }))).toBe(EWheelIntent.Pan);
    advanceMs(16);
    expect(resolver(makeChromiumMouseWheelEvent({ deltaY: 100 }))).toBe(EWheelIntent.Pan);
    advanceMs(50);
    expect(resolver(makeChromiumMouseWheelEvent({ deltaY: 100 }))).toBe(EWheelIntent.Zoom);
  });

  it("rapid stream sticky does not override I1 pinch zoom", () => {
    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    expect(resolver(makeWheelEvent({ deltaY: -13 }))).toBe(EWheelIntent.Pan);
    advanceMs(16);
    expect(resolver(makeWheelEvent({ deltaY: -10, metaKey: true }))).toBe(EWheelIntent.Zoom);
  });

  it("rapid stream sticky does not block pan after I5:last-intent first tick", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    // Ambiguous fractional slow tick → I5:last-intent (default zoom), not a confident rule.
    resolver(makeWheelEvent({ deltaY: -2.5, deltaX: 0.3 }));
    advanceMs(16);
    expect(resolver(makeWheelEvent({ deltaY: -1.7, deltaX: 0.1 }))).toBe(EWheelIntent.Pan);

    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I5_LAST_INTENT);
    expect(entries[1]?.rule).toBe(WHEEL_INTENT_RULE.I3_RAPID_SMALL);
  });

  it("integer PIXEL scroll with deltaX noise stays pan in rapid stream", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -4 }));
    expect(resolver(makeWheelEvent({ deltaY: -100, deltaX: 2 }))).toBe(EWheelIntent.Pan);
    resolver(makeWheelEvent({ deltaY: -4 }));
    expect(resolver(makeWheelEvent({ deltaY: -20, deltaX: 3 }))).toBe(EWheelIntent.Pan);
  });

  it("slow integer scroll uses I3:integer-trackpad-slow rule id", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    nowMs = 1000;
    const resolver = createWheelIntentResolver();
    resolver(makeWheelEvent({ deltaY: -4, deltaX: 0 }));

    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I3_INTEGER_TRACKPAD_SLOW);
    expect(entries[0]?.result).toBe(EWheelIntent.Pan);
  });

  it("rapid discrete mouse wheel steps (≥20px fractional) with mouseWheelBehavior=zoom stay zoom", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -25.5 }));
    const intent = resolver(makeWheelEvent({ deltaY: -25.5 }));

    expect(intent).toBe(EWheelIntent.Zoom);
  });

  it("rapid integer vertical wheel with mouseWheelBehavior=scroll resolves to pan", () => {
    const resolver = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });

    resolver(makeWheelEvent({ deltaY: -10 }));
    const intent = resolver(makeWheelEvent({ deltaY: -10 }));

    expect(intent).toBe(EWheelIntent.Pan);
  });

  it("rapid LINE-mode wheel ticks respect mouseWheelBehavior", () => {
    const resolver = createWheelIntentResolver();
    const lineEvent = makeWheelEvent({
      deltaY: -1,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
    });

    resolver(lineEvent);
    expect(resolver(lineEvent)).toBe(EWheelIntent.Zoom);
    const scroll = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });
    expect(scroll(lineEvent)).toBe(EWheelIntent.Pan);
  });

  it("vertical wheel with deltaX noise stays zoom when vertical dominates (fractional mouse)", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -100.5, deltaX: 2.1 }));
    expect(resolver(makeWheelEvent({ deltaY: -120.25, deltaX: -3.4 }))).toBe(EWheelIntent.Zoom);
  });

  it("fractional smoothing events after a wheel tick stay zoom in burst", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -25.5 }));
    expect(resolver(makeWheelEvent({ deltaY: -6.4, deltaX: 0 }))).toBe(EWheelIntent.Zoom);
    expect(entries[1]?.rule).toBe(WHEEL_INTENT_RULE.I4_BURST_SMOOTHING);
    expect(resolver(makeWheelEvent({ deltaY: -25.5 }))).toBe(EWheelIntent.Zoom);
  });

  it("smooth mouse wheel ramp (fractional deltas) stays zoom", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: 4.000244140625 }));
    expect(resolver(makeWheelEvent({ deltaY: 34.15283203125 }))).toBe(EWheelIntent.Zoom);
    expect(resolver(makeWheelEvent({ deltaY: 153.34228515625 }))).toBe(EWheelIntent.Zoom);
  });

  it("rapid small fractional deltas resolve to pan (trackpad inertia)", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -2.5, deltaX: 0.3 }));
    const intent = resolver(makeWheelEvent({ deltaY: -1.7, deltaX: 0.1 }));

    expect(intent).toBe(EWheelIntent.Pan);
  });

  it("pinch gesture (ctrl + small delta) resolves to zoom", () => {
    const resolver = createWheelIntentResolver();
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const intent = resolver(makeWheelEvent({ deltaY: -2, ctrlKey: true }));

    expect(intent).toBe(EWheelIntent.Zoom);
    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I1_PINCH);
    expect(isPinchZoomGesture(makeWheelEvent({ deltaY: -2, ctrlKey: true }))).toBe(true);
  });

  it("Mac Cmd+scroll with large integer deltas resolves to zoom (not trackpad pan)", () => {
    const resolver = createWheelIntentResolver();
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    resolver(makeWheelEvent({ deltaY: -100, metaKey: true }));
    expect(resolver(makeWheelEvent({ deltaY: -20, metaKey: true }))).toBe(EWheelIntent.Zoom);
    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I1_PINCH);
    expect(entries[1]?.rule).toBe(WHEEL_INTENT_RULE.I1_PINCH);
    expect(isPinchZoomGesture(makeWheelEvent({ deltaY: -100, metaKey: true }))).toBe(true);
  });

  it("Mac Cmd+scroll stays zoom through inertia tail (fractional small deltas)", () => {
    const resolver = createWheelIntentResolver();

    resolver(makeWheelEvent({ deltaY: -100, metaKey: true }));
    expect(resolver(makeWheelEvent({ deltaY: -2.5, deltaX: 0.3, metaKey: true }))).toBe(EWheelIntent.Zoom);
    advanceMs(850);
    expect(resolver(makeWheelEvent({ deltaY: -1.7, deltaX: 0.1, metaKey: true }))).toBe(EWheelIntent.Zoom);
  });

  it("modifier + large integer PIXEL delta resolves to zoom (trackpad Ctrl/Cmd scroll)", () => {
    const resolver = createWheelIntentResolver();
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    expect(resolver(makeWheelEvent({ deltaY: -100, ctrlKey: true }))).toBe(EWheelIntent.Zoom);
    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I1_PINCH);
    expect(isPinchZoomGesture(makeWheelEvent({ deltaY: -100, ctrlKey: true }))).toBe(true);
  });

  it("modifier + LINE mode wheel still follows mouseWheelBehavior (mouse, not trackpad)", () => {
    const resolver = createWheelIntentResolver();
    const lineEvent = makeWheelEvent({
      deltaY: -1,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
      ctrlKey: true,
    });

    expect(resolver(lineEvent)).toBe(EWheelIntent.Zoom);
    const scroll = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });
    expect(scroll(lineEvent)).toBe(EWheelIntent.Pan);
  });

  it("predominant horizontal scroll resolves to pan", () => {
    const resolver = createWheelIntentResolver();

    const intent = resolver(makeWheelEvent({ deltaX: -10, deltaY: -1 }));
    expect(intent).toBe(EWheelIntent.Pan);
  });

  it("diagonal scroll resolves to pan regardless of mouseWheelBehavior", () => {
    const resolver = createWheelIntentResolver();
    expect(resolver(makeWheelEvent({ deltaX: -5, deltaY: -5 }))).toBe(EWheelIntent.Pan);
  });

  it("slow small fractional mouse notch respects mouseWheelBehavior=zoom", () => {
    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    expect(resolver(makeWheelEvent({ deltaY: -4.000244140625 }))).toBe(EWheelIntent.Zoom);
    advanceMs(850);
    expect(resolver(makeWheelEvent({ deltaY: -4.000244140625 }))).toBe(EWheelIntent.Zoom);
  });

  it("slow small fractional mouse notch respects mouseWheelBehavior=scroll", () => {
    const resolver = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });

    nowMs = 1000;
    expect(resolver(makeWheelEvent({ deltaY: -4.000244140625 }))).toBe(EWheelIntent.Pan);
  });

  it("slow ambiguous scroll with scroll mode resolves to pan via integer trackpad", () => {
    const resolver = createWheelIntentResolver({ mouseWheelBehavior: "scroll" });

    const intent = resolver(makeWheelEvent({ deltaY: -4, deltaX: 0 }));
    expect(intent).toBe(EWheelIntent.Pan);
  });

  it("slow ambiguous fractional vertical scroll uses mouseWheelBehavior=zoom", () => {
    const resolver = createWheelIntentResolver();

    const intent = resolver(makeWheelEvent({ deltaY: -4.5, deltaX: 0 }));
    expect(intent).toBe(EWheelIntent.Zoom);
  });

  it("I5:last-intent carries forward previous classification", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();

    nowMs = 1000;
    resolver(makeWheelEvent({ deltaY: -4 }));
    advanceMs(850);
    const intent = resolver(makeWheelEvent({ deltaY: -2.2, deltaX: 0 }));

    expect(intent).toBe(EWheelIntent.Pan);
    expect(entries[1]?.rule).toBe(WHEEL_INTENT_RULE.I5_LAST_INTENT);
  });

  it("LINE mode rapid wheel is mouse (deltaMode !== 0), never trackpad pan", () => {
    const resolver = createWheelIntentResolver();
    const lineEvent = makeWheelEvent({
      deltaY: -1,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
    });

    resolver(lineEvent);
    expect(resolver(lineEvent)).toBe(EWheelIntent.Zoom);
  });

  it("enableWheelIntentDebug emits full resolver input and signals", () => {
    const entries: TWheelIntentDebugEntry[] = [];
    enableWheelIntentDebug((entry) => {
      entries.push(entry);
    });

    const resolver = createWheelIntentResolver();
    resolver(makeWheelEvent({ deltaY: -25.5, deltaX: 0 }));

    expect(entries).toHaveLength(1);
    expect(entries[0]?.input.deltaY).toBe(-25.5);
    expect(entries[0]?.mouseWheelBehavior).toBe("zoom");
    expect(entries[0]?.signals.isClassicMouseWheelStep).toBe(true);
    expect(entries[0]?.signals.isPixelDeltaMode).toBe(true);
    expect(entries[0]?.rule).toBe(WHEEL_INTENT_RULE.I4_MOUSE_WHEEL_STEP);
  });
});
