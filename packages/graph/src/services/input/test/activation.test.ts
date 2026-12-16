import { Graph } from "../../../graph";
import { globalScheduler } from "../../../lib/Scheduler";
import { ECanDrag } from "../../../store/settings";

describe("pointer activation", () => {
  let graph: Graph;
  let root: HTMLDivElement;
  let events: string[];

  beforeEach(() => {
    jest.useFakeTimers();
    root = document.body.appendChild(document.createElement("div"));
    Object.defineProperties(root, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
    graph = new Graph(
      {
        settings: { input: { doubleClickInterval: 700, doubleClickDistance: 8, clickTolerance: 3, dragThreshold: 8 } },
      },
      root
    );
    graph.start();
    graph.setEntities({
      blocks: [
        { id: "a", is: "Block", name: "A", x: 10, y: 10, width: 100, height: 80 },
        { id: "b", is: "Block", name: "B", x: 110, y: 10, width: 100, height: 80 },
      ],
      connections: [],
    });
    graph.cameraService.set({ width: 600, height: 400, x: 0, y: 0, scale: 1 });
    for (let i = 0; i < 3; i++) globalScheduler.performUpdate();
    events = [];
    const observe = (event: { type: string; preventDefault(): void }) => {
      events.push(event.type);
      event.preventDefault();
    };
    graph.on("click", observe);
    graph.on("dblclick", observe);
  });

  afterEach(() => {
    graph.unmount();
    root.remove();
    jest.useRealTimers();
  });

  function send(type: string, x: number, init: PointerEventInit = {}, time = performance.now()) {
    const event = new PointerEvent(type, {
      pointerType: "mouse",
      pointerId: 1,
      clientX: x,
      clientY: 50,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    Object.defineProperty(event, "timeStamp", { value: time });
    root.dispatchEvent(event);
  }
  function click(x: number, init: PointerEventInit = {}) {
    send("pointerdown", x, init);
    send("pointerup", x, init);
  }

  it("resolves hover, press and click targets through the same scene lookup", () => {
    const resolveTarget = jest.spyOn(graph.input.hover, "resolveTarget");
    const block = graph.blocks.getBlockState("a")?.getViewComponent();
    expect(block).toBeDefined();
    let queriesAtRelease = 0;
    graph.on("release", () => {
      queriesAtRelease = resolveTarget.mock.calls.length;
    });

    send("pointermove", 50, { buttons: 0 });
    globalScheduler.performUpdate();
    expect(graph.input.$hoveredComponent.peek()).toBe(block);
    click(50, { pointerType: "touch" });

    expect(queriesAtRelease).toBe(2);
    expect(resolveTarget.mock.calls.map(([sample]) => ("type" in sample ? sample.type : sample.canvas.x))).toEqual([
      "pointermove",
      "pointerdown",
      50,
    ]);
    expect(resolveTarget.mock.results.map(({ value }) => value?.target)).toEqual([block, block, block]);
    expect(events).toEqual(["click"]);
  });

  function replaceBlockKeepingView() {
    const first = graph.blocks.getBlockState("a")?.getViewComponent();
    graph.blocks.deleteBlocks(["a"]);
    graph.api.addBlock({ id: "a", is: "Block", name: "New", x: 10, y: 10, width: 100, height: 80 });
    for (let i = 0; i < 3; i++) globalScheduler.performUpdate();
    expect(graph.blocks.getBlockState("a")?.getViewComponent()).toBe(first);
  }

  it.each([
    [700, 8, true],
    [701, 8, false],
    [700, 9, false],
  ] as const)("pairs clicks with %i ms and %i CSS px separation", (interval, distance, matches) => {
    click(50);
    expect(events).toEqual(["click"]);
    jest.advanceTimersByTime(interval);
    click(50 + distance);
    expect(events).toEqual(matches ? ["click", "click", "dblclick"] : ["click", "click"]);
  });

  it.each(["open", "closed"] as const)("activates only releases owned by the graph in %s shadow mode", (mode) => {
    const host = document.body.appendChild(document.createElement("div"));
    const shadow = host.attachShadow({ mode });
    shadow.appendChild(root);
    const nested = root.appendChild(document.createElement("div"));
    nested.className = "graph-root";
    const sibling = shadow.appendChild(document.createElement("div"));
    const sample = (target: Element, type: "pointerdown" | "pointerup") => {
      // jsdom handles shadow retargeting but does not lay out elements for elementFromPoint.
      Object.defineProperty(shadow, "elementFromPoint", { configurable: true, value: () => target });
      target.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "mouse",
          pointerId: 1,
          button: 0,
          buttons: type === "pointerdown" ? 1 : 0,
          clientX: 50,
          clientY: 50,
          bubbles: true,
          composed: true,
        })
      );
    };
    try {
      for (const target of [nested, sibling, document.body, root]) {
        sample(root, "pointerdown");
        sample(target, "pointerup");
        expect(events).toEqual(target === root ? ["click"] : []);
      }
    } finally {
      host.remove();
    }
  });

  it("uses the physical interval when a busy main thread delivers two clicks together", () => {
    send("pointerdown", 50, {}, 1);
    send("pointerup", 50, {}, 5);
    send("pointerdown", 50, {}, 900);
    send("pointerup", 50, {}, 910);
    expect(events).toEqual(["click", "click"]);
  });

  describe("exclusive clicks", () => {
    beforeEach(() => graph.updateSettings({ input: { clickPolicy: "exclusive" } }));

    it("delays the single including its default, using the original route and coordinates", () => {
      const a = graph.blocks.getBlockState("a");
      const view = a?.getViewComponent();
      if (!view || !a) throw new Error("Missing block A");
      const seen: string[] = [];
      graph.on("click", () => seen.push("capture"), { capture: true });
      view.on("click", ({ point, event, target }) => {
        expect(target).toBe(view);
        expect(event.type).toBe("pointerup");
        expect(point.world.x).toBe(50);
        seen.push("block");
      });
      graph.on("click", () => seen.push("bubble"));
      click(50);
      graph.cameraService.move(40, 0);
      jest.advanceTimersByTime(699);
      expect(seen).toEqual([]);
      expect(a.isSelected()).toBe(false);
      jest.advanceTimersByTime(1);
      expect(seen).toEqual(["capture", "block", "bubble"]);
      expect(events).toEqual(["click"]);
      // The graph listener's preventDefault still vetoes selection at delivery.
      expect(a.isSelected()).toBe(false);
    });

    it.each(["mouse", "touch"])(
      "pairs %s releases exactly once and starts a fresh window for a third click",
      (type) => {
        graph.on("press", ({ type }) => events.push(type));
        graph.on("release", ({ type }) => events.push(type));
        click(50, { pointerType: type, pointerId: 1 });
        jest.advanceTimersByTime(600);
        click(52, { pointerType: type, pointerId: type === "touch" ? 2 : 1 });
        expect(events).toEqual(["press", "release", "press", "release", "dblclick"]);
        click(52, { pointerType: type, pointerId: type === "touch" ? 3 : 1 });
        jest.advanceTimersByTime(701);
        expect(events.slice(5)).toEqual(["press", "release", "click"]);
      }
    );

    it("delivers successive targets in order before pairing another block's double click", () => {
      const a = graph.blocks.getBlockState("a")?.getViewComponent();
      const b = graph.blocks.getBlockState("b")?.getViewComponent();
      const targets: unknown[] = [];
      graph.on("click", ({ target }) => targets.push(target));
      graph.on("dblclick", ({ target }) => targets.push(target));
      click(108);
      click(112);
      click(112);
      jest.advanceTimersByTime(701);
      expect(events).toEqual(["click", "dblclick"]);
      expect(targets).toHaveLength(2);
      expect(targets[0]).toBe(a);
      expect(targets[1]).toBe(b);
    });

    it("discards the second pending click when the first click's listener stops the graph", () => {
      const a = graph.blocks.getBlockState("a")?.getViewComponent();
      const clicked = jest.fn();
      graph.on(
        "click",
        ({ target }) => {
          clicked(target);
          graph.stop();
        },
        { once: true }
      );

      click(50);
      expect(clicked).not.toHaveBeenCalled();
      click(150);
      expect(clicked).toHaveBeenCalledTimes(1);
      expect(clicked).toHaveBeenCalledWith(a);

      graph.start();
      const clicksAfterRestart = jest.fn();
      graph.on("click", ({ target }) => clicksAfterRestart(target));
      jest.advanceTimersByTime(700);
      expect(clicksAfterRestart).not.toHaveBeenCalled();

      const b = graph.blocks.getBlockState("b")?.getViewComponent();
      click(150);
      jest.advanceTimersByTime(700);
      expect(clicksAfterRestart).toHaveBeenCalledTimes(1);
      expect(clicksAfterRestart).toHaveBeenCalledWith(b);
    });

    it("retains a completed single when a subsequent pair of contacts becomes a pinch", () => {
      graph.updateSettings({ input: { touchPolicy: "editor" } });
      const finger = { pointerType: "touch", pointerId: 3 };
      click(50, finger);
      send("pointerdown", 50, finger);
      send("pointerdown", 140, { ...finger, pointerId: 4 });
      send("pointerup", 140, { ...finger, pointerId: 4 });
      send("pointerup", 50, finger);
      jest.advanceTimersByTime(701);
      expect(events).toEqual(["click"]);
    });

    it("starts a new sequence after switching click policy", () => {
      click(50);
      graph.updateSettings({ input: { clickPolicy: "immediate" } });
      click(50);
      expect(events).toEqual(["click", "click"]);
      jest.advanceTimersByTime(701);
      expect(events).toEqual(["click", "click"]);
    });

    it("drops delayed work when the target is removed or the graph is detached", () => {
      click(50);
      graph.blocks.deleteBlocks(["a"]);
      jest.advanceTimersByTime(701);
      expect(events).toEqual([]);
      click(400);
      graph.detach();
      jest.advanceTimersByTime(701);
      expect(events).toEqual([]);
    });

    it("does not deliver to a view rebound to another block with the same id", () => {
      click(50);
      replaceBlockKeepingView();
      click(50);
      jest.advanceTimersByTime(701);
      expect(events).toEqual(["click"]);
    });
  });

  it.each(["longpress", "dragstart"] as const)("skips %s for a rebound press target", (gesture) => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    const listener = jest.fn();
    graph.on(gesture, listener);
    const touch = { pointerType: "touch", pointerId: 3 };
    send("pointerdown", 50, touch);
    replaceBlockKeepingView();
    if (gesture === "longpress") jest.advanceTimersByTime(501);
    else send("pointermove", 65, touch);
    send("pointerup", 65, touch);
    expect(listener).not.toHaveBeenCalled();
  });

  it("discards a claim when a dragstart handler removes the press target", () => {
    const start = jest.fn();
    graph.on("dragstart", ({ claim }) => {
      claim({ owner: "tool", start });
      graph.blocks.deleteBlocks(["a"]);
    });
    send("pointerdown", 50);
    send("pointermove", 65);
    send("pointerup", 65);
    expect(start).not.toHaveBeenCalled();
  });

  it("requires the same live component, even for adjacent blocks", () => {
    click(108);
    click(112);
    expect(events).toEqual(["click", "click"]);
    graph.updateSettings({ input: { clickTolerance: 4 } });
    send("pointerdown", 108);
    send("pointerup", 112);
    expect(events).toEqual(["click", "click"]);
  });

  it("starts a fresh click pair after a target is replaced with the same block ID", () => {
    click(50);
    const first = graph.blocks.getBlockState("a")!.getViewComponent();
    graph.setEntities({ blocks: [], connections: [] });
    globalScheduler.performUpdate();
    graph.setEntities({
      blocks: [{ id: "a", is: "Block", name: "A", x: 10, y: 10, width: 100, height: 80 }],
      connections: [],
    });
    for (let i = 0; i < 3; i++) globalScheduler.performUpdate();
    expect(graph.blocks.getBlockState("a")!.getViewComponent() !== first).toBe(true);
    click(50);
    expect(events).toEqual(["click", "click"]);
  });

  it("borrows the host touch-action only while editor navigation is enabled", () => {
    expect(root.style.touchAction).toBe("none");
    graph.updateSettings({ input: { touchPolicy: "page" } });
    root.style.touchAction = "pan-y";
    graph.updateSettings({ input: { clickTolerance: 7 } });
    expect(root.style.touchAction).toBe("pan-y");
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    expect(root.style.touchAction).toBe("none");
    graph.updateSettings({ input: { touchPolicy: "page" } });
    expect(root.style.touchAction).toBe("pan-y");
    root.style.touchAction = "pan-x";
    graph.stop();
    expect(root.style.touchAction).toBe("pan-x");
  });

  it.each(["", "true", "plaintext-only"])("leaves pointer input to a nested editable with value %j", (value) => {
    const editable = root.appendChild(document.createElement("div"));
    editable.setAttribute("contenteditable", value);
    const text = editable.appendChild(document.createElement("span"));
    graph.on("press", ({ type }) => events.push(type));
    graph.on("dragstart", ({ type }) => events.push(type));
    for (const [type, x] of [
      ["pointerdown", 50],
      ["pointermove", 75],
      ["pointerup", 75],
    ] as const) {
      text.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          pointerId: 1,
          pointerType: "mouse",
          clientX: x,
          clientY: 50,
        })
      );
    }
    expect(events).toEqual([]);
  });

  it("interrupts a pending hold when a second touch lands on a native control", () => {
    graph.on("longpress", ({ type }) => events.push(type));
    const finger = { pointerType: "touch", pointerId: 3 };
    send("pointerdown", 50, finger);
    const input = root.appendChild(document.createElement("input"));
    input.addEventListener("pointerdown", (event) => event.stopPropagation());
    input.dispatchEvent(new PointerEvent("pointerdown", { ...finger, pointerId: 4, bubbles: true }));
    jest.advanceTimersByTime(500);
    send("pointerup", 50, finger);
    expect(events).toEqual([]);
  });

  it.each([
    [4, false],
    [8, true],
    [15, true],
  ] as const)("accounts for a coalesced pen excursion of %i CSS px", (distance, drags) => {
    const pen = { pointerId: 3, pointerType: "pen", buttons: 1, clientY: 50 };
    graph.on("longpress", ({ type }) => events.push(type));
    graph.on("dragstart", ({ point, preventDefault }) => {
      events.push(`drag at ${point.canvas.x}`);
      preventDefault();
    });
    send("pointerdown", 50, pen);
    const move = new PointerEvent("pointermove", { ...pen, clientX: 50, bubbles: true });
    Object.defineProperty(move, "getCoalescedEvents", {
      value: () => [new PointerEvent("pointermove", { ...pen, clientX: 50 + distance }), move],
    });
    root.dispatchEvent(move);
    jest.advanceTimersByTime(500);
    send("pointerup", 50, { ...pen, buttons: 0 });
    expect(events).toEqual(drags ? [`drag at ${50 + distance}`] : []);
  });

  describe("coalesced drag start", () => {
    function drag(from: number, through: number, to: number) {
      const pen = { pointerType: "pen", pointerId: 3, clientY: 50 };
      send("pointerdown", from, pen);
      const crossing = new PointerEvent("pointermove", { ...pen, buttons: 1, clientX: through, cancelable: true });
      const event = new PointerEvent("pointermove", {
        ...pen,
        buttons: 1,
        clientX: to,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, "getCoalescedEvents", { value: () => [crossing] });
      root.dispatchEvent(event);
      send("pointerup", to, pen);
      return event;
    }

    it.each([
      [50, [75, 50]],
      [75, [75]],
    ] as const)("passes the crossing and final position %i to the owner once each", (to, expected) => {
      const start = jest.fn();
      const move = jest.fn();
      const recognized = jest.fn();
      graph.on("dragstart", ({ event, claim }) => {
        recognized(event);
        claim({ owner: "ink", start, move });
      });

      const event = drag(50, 75, to);
      expect(recognized.mock.calls.map(([e]) => e.clientX)).toEqual([75]);
      expect(start.mock.calls.map(([e]) => e.clientX)).toEqual([75]);
      expect(move.mock.calls.map(([e]) => e.clientX)).toEqual(expected);
      expect(event.defaultPrevented).toBe(true);
    });

    it("moves the block through the threshold crossing before returning", () => {
      graph.updateSettings({ canDrag: ECanDrag.ALL });
      const block = graph.blocks.getBlockState("a")!.getViewComponent()!;
      const handleDrag = jest.spyOn(block, "handleDrag");
      drag(50, 75, 50);
      expect(handleDrag.mock.calls.map(([, context]) => context.currentCoords[0])).toEqual([75, 50]);
    });

    it("pans the camera through the threshold crossing before returning", () => {
      const pan = jest.spyOn(graph.cameraService, "move");
      drag(300, 325, 300);
      expect(pan.mock.calls.map(([x]) => x)).toEqual([25, -25]);
    });
  });

  it("checks the entire press excursion, including a return before release", () => {
    send("pointerdown", 50);
    send("pointermove", 54);
    send("pointerup", 50);
    send("pointerdown", 50);
    send("pointerup", 53);
    expect(events).toEqual(["click"]);
  });

  it("keeps dismissing a handled Escape inside an HTML control local to that control", () => {
    const input = root.appendChild(document.createElement("input"));
    input.addEventListener("keydown", (event) => event.preventDefault());
    send("pointerdown", 50);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    send("pointerup", 50);
    expect(events).toEqual(["click"]);
  });

  it.each(["before threshold", "during dragstart"])("cancels a pending drag %s", (when) => {
    const start = jest.fn();
    graph.on("dragstart", (event) => {
      event.claim({ owner: "port", start });
      if (when === "during dragstart") graph.dragService.cancel();
    });
    send("pointerdown", 50);
    if (when === "before threshold") graph.dragService.cancel();
    send("pointermove", 65);
    send("pointerup", 65);
    expect(start).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it.each(["pointerup", "pointercancel", "Escape", "detach"] as const)(
    "ends a component's press signal once on %s",
    (reason) => {
      const block = graph.blocks.getBlockState("a")?.getViewComponent();
      if (!block) throw new Error("Missing block a");
      const finished = jest.fn();
      const release = jest.fn();
      block.on("press", ({ signal }) => signal.addEventListener("abort", finished));
      graph.on("release", release);
      send("pointerdown", 50);
      expect(finished).not.toHaveBeenCalled();
      if (reason === "Escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      else if (reason === "detach") graph.detach();
      else send(reason, 50);
      send("pointerup", 50);
      expect(finished).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledTimes(reason === "pointerup" ? 1 : 0);
      expect(events).toEqual(reason === "pointerup" ? ["click"] : []);
    }
  );

  it.each([50, 250])("keeps the press target at %i for a claim without a hover override", (startX) => {
    graph.on("dragstart", ({ claim }) => claim({ owner: "external", autopanning: false }));
    send("pointerdown", startX);
    const initial = graph.input.$hoveredComponent.peek();
    send("pointermove", startX + 10);
    const hits = jest.spyOn(graph, "getElementOverPoint");
    send("pointermove", 155);
    jest.advanceTimersByTime(100);
    globalScheduler.performUpdate();
    expect(hits).not.toHaveBeenCalled();
    expect(graph.input.$hoveredComponent.peek()).toBe(initial);
    send("pointerup", 155);
    send("pointermove", 156, { buttons: 0 });
    jest.advanceTimersByTime(100);
    globalScheduler.performUpdate();
    expect(graph.input.$hoveredComponent.peek()).toBe(graph.blocks.getBlockState("b")?.getViewComponent());
  });

  it("restores the pressed block before the first claimed drag callback", () => {
    const target = graph.blocks.getBlockState("a")?.getViewComponent();
    const observed = jest.fn();
    graph.on("dragstart", ({ claim }) =>
      claim({ owner: "external", start: () => observed(graph.input.$hoveredComponent.peek() === target) })
    );
    send("pointerdown", 105);
    expect(graph.input.$hoveredComponent.peek() === target).toBe(true);
    send("pointermove", 112);
    globalScheduler.performUpdate();
    expect(graph.input.$hoveredComponent.peek()).toBe(graph.blocks.getBlockState("b")?.getViewComponent());
    send("pointermove", 125);
    expect(observed).toHaveBeenCalledWith(true);
  });

  it("commits an end-only claim on release and never on programmatic cancellation", () => {
    const end = jest.fn();
    graph.on("dragstart", ({ claim }) => claim({ owner: "external", end }));
    send("pointerdown", 50);
    send("pointermove", 65);
    graph.dragService.cancel();
    send("pointerup", 65);
    expect(end).not.toHaveBeenCalled();

    send("pointerdown", 50);
    send("pointermove", 65);
    send("pointerup", 65);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("resolves competing claims in either listener order (%s)", (reverse) => {
    const first = { owner: "tool", claimant: {}, start: jest.fn() };
    const second = { owner: "tool", claimant: {}, start: jest.fn() };
    for (const operation of reverse ? [second, first] : [first, second]) {
      graph.on("dragstart", (event) => event.claim(operation));
    }
    const log: string[] = [];
    graph.on("dragstart", () => log.push("afterDispatch"), { afterDispatch: true });
    graph.updateSettings({
      input: {
        resolveDragClaimConflict(event, claims) {
          log.push("resolve");
          expect(event.currentTarget).toBeNull();
          expect(event.pressEvent.shiftKey).toBe(true);
          expect(claims.map(({ recipient, phase }) => [recipient === graph, phase])).toEqual([
            [true, "normal"],
            [true, "normal"],
          ]);
          return claims.find(({ claimant }) => claimant === second.claimant);
        },
      },
    });

    send("pointerdown", 50, { shiftKey: true });
    send("pointermove", 65);
    send("pointerup", 65);

    expect(log).toEqual(["afterDispatch", "resolve"]);
    expect(first.start).not.toHaveBeenCalled();
    expect(second.start).toHaveBeenCalledTimes(1);
  });

  it.each([
    { decision: "selects the withdrawn claim", select: true },
    { decision: "defers after withdrawing a claim", select: false },
  ])("checks the active claims when the resolver $decision", ({ select }) => {
    const start = jest.fn();
    const other = jest.fn();
    let withdraw: (() => void) | undefined;
    graph.on("dragstart", (event) => {
      withdraw = event.claim({ owner: "selected", start });
    });
    graph.on("dragstart", (event) => event.claim({ owner: "other", start: other }));
    graph.updateSettings({
      input: {
        resolveDragClaimConflict(_event, claims) {
          withdraw?.();
          return select ? claims.find(({ owner }) => owner === "selected") : undefined;
        },
      },
    });
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      send("pointerdown", 50);
      send("pointermove", 65);
      send("pointerup", 65);
      expect(start).not.toHaveBeenCalled();
      expect(other).toHaveBeenCalledTimes(select ? 0 : 1);
      expect(graph.blocks.getBlockState("a")?.x).toBe(10);
      expect(warn).toHaveBeenCalledTimes(select ? 1 : 0);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([false, true])("suppresses equal component claims and allows withdrawal in either order (%s)", (reverse) => {
    const target = graph.blocks.getBlockState("a")?.getViewComponent();
    if (!target) throw new Error("Missing drag target");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const names = reverse ? ["B", "A"] : ["A", "B"];
    let withdrawn = false;
    try {
      names.forEach((owner) => {
        target.on("dragstart", ({ claim }) => {
          const cancel = claim({ owner, start: () => events.push(owner), end: () => events.push("end") });
          if (owner === "A" && withdrawn) cancel();
        });
      });
      for (const second of [false, true]) {
        withdrawn = second;
        send("pointerdown", 50);
        send("pointermove", 65);
        send("pointerup", 65);
        expect(events).toEqual(second ? ["B", "end"] : []);
      }
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("Conflicting graph drag claims:", "A, B");
      expect(graph.blocks.getBlockState("a")?.x).toBe(10);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([false, true])(
    "Escape aborts a pending press including hold and deferred activation (Shift: %s)",
    (shiftKey) => {
      graph.updateSettings({ input: { clickPolicy: "exclusive", touchPolicy: "editor" } });
      click(50);
      graph.on("press", ({ signal }) => signal.addEventListener("abort", () => events.push("abort")));
      graph.on("release", () => events.push("release"));
      graph.on("longpress", () => events.push("hold"));
      const pen = { pointerType: "pen", shiftKey };
      send("pointerdown", 50, pen);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      jest.advanceTimersByTime(800);
      send("pointerup", 50, pen);
      expect(events).toEqual(["abort"]);
      send("pointerdown", 50, pen);
      graph.dragService.cancel();
      send("pointerup", 50, pen);
      jest.advanceTimersByTime(800);
      expect(events).toEqual(["abort", "release", "abort", "click"]);
    }
  );

  it("keeps a held touch out of pinch until both contacts have lifted", () => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    graph.on("longpress", () => events.push("hold"));
    graph.on("pinch", ({ phase }) => events.push(phase));
    graph.on("release", () => events.push("release"));
    const first = { pointerType: "touch", pointerId: 5 };
    const second = { ...first, pointerId: 6 };
    send("pointerdown", 50, first);
    jest.advanceTimersByTime(501);
    send("pointerdown", 150, second);
    send("pointermove", 170, second);
    send("pointerup", 50, first);
    send("pointerup", 170, second);
    click(50, first);
    expect(events).toEqual(["hold", "release", "release", "click"]);
  });

  it.each(["start", "unsubscribe", "Escape", "hidden", "replace", "invalid buttons", "same ID"] as const)(
    "delivers one cancellation on %s and accepts the next contact",
    (reason) => {
      const unsubscribe = graph.on("dragstart", ({ claim }) => {
        const withdraw = claim({
          owner: "Handle",
          cursor: "grabbing",
          start: () => {
            events.push("start");
            if (reason === "start") withdraw();
          },
          move: () => events.push("move"),
          cancel: () => {
            events.push("cancel");
            withdraw();
          },
          end: () => events.push("end"),
        });
      });
      send("pointerdown", 50);
      send("pointermove", 65);
      if (reason === "unsubscribe") unsubscribe();
      if (reason === "Escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      if (reason === "hidden") {
        const visibility = jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        visibility.mockRestore();
      }
      if (reason === "replace") replaceBlockKeepingView();
      if (reason === "invalid buttons") send("pointermove", 70, { buttons: 0, button: -1 });
      if (reason === "same ID") send("pointerdown", 50);
      send("pointermove", 67, { button: -1 });
      // Late signals must never turn cancellation into a drop.
      send("pointercancel", 70);
      send("pointerup", 70);
      const expected = reason === "start" ? ["start", "cancel"] : ["start", "move", "cancel"];
      if (reason === "same ID") expected.push("start", "move", "cancel");
      expect(events).toEqual(expected);
      expect(graph.cameraService.isAutoPanningEnabled()).toBe(false);
      expect(graph.getCursorLayer().isAuto()).toBe(true);
      unsubscribe();
      graph.on("dragstart", ({ claim }) => claim({ owner: "Next", end: () => events.push("next") }), { once: true });
      send("pointerdown", 50);
      send("pointermove", 65);
      send("pointerup", 65);
      expect(events.at(-1)).toBe("next");
    }
  );

  it("a vetoed release closes the press before the claimed drop at its final coordinates", () => {
    graph.on("press", ({ signal }) => signal.addEventListener("abort", () => events.push("abort")));
    graph.on("release", (event) => {
      event.preventDefault();
      events.push("release");
    });
    graph.on(
      "dragstart",
      ({ claim }) => {
        claim({ owner: "Handle", end: (_, [x]) => events.push(`end:${x}`) });
      },
      { once: true }
    );
    click(50);
    send("pointerdown", 50);
    send("pointermove", 58);
    send("pointerup", 80);
    expect(events).toEqual(["release", "abort", "release", "abort", "end:80"]);
  });

  it.each(["pointerup", "pointercancel"] as const)("publishes final component geometry on idle after %s", (end) => {
    graph.updateSettings({ canDrag: ECanDrag.ALL });
    graph.setConstants({ block: { SNAPPING_GRID_SIZE: 1 } });
    let active = false;
    graph.on("block-drag-end", () => events.push("component end"));
    const stop = graph.dragService.$state.subscribe((state) => {
      if (active && !state.isDragging) events.push(`idle:${state.cancelled}:${graph.blocks.getBlockState("a")?.x}`);
      active = state.isDragging;
    });
    send("pointerdown", 50);
    send("pointermove", 67);
    send(end, 67);
    stop();
    expect(events).toEqual(["component end", `idle:${end === "pointercancel"}:27`]);
  });

  it("reports a resolver error and still releases the press", () => {
    const error = new Error("Drag resolver failed");
    const resolve = jest.fn(() => {
      throw error;
    });
    const start = jest.fn();
    const endPress = jest.fn();
    graph.updateSettings({ canDrag: ECanDrag.ALL, input: { resolveDragClaimConflict: resolve } });
    graph.on("press", ({ signal }) => signal.addEventListener("abort", endPress));
    graph.on("release", () => events.push("release"));
    graph.on("dragstart", (event) => event.claim({ owner: "first", start }));
    graph.on("dragstart", (event) => event.claim({ owner: "second", start }));

    send("pointerdown", 50);
    send("pointermove", 65);
    expect(() => jest.runAllTicks()).toThrow(error);
    send("pointermove", 80);
    send("pointerup", 80);

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    expect(graph.blocks.getBlockState("a")?.x).toBe(10);
    expect(endPress).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["release"]);
  });

  it("keeps capture and normal claims distinct when the resolver stops the graph", () => {
    const start = jest.fn();
    graph.on("dragstart", (event) => event.claim({ owner: "capture", start }), { capture: true });
    graph.on("dragstart", (event) => event.claim({ owner: "normal", start }));
    const phases: string[] = [];
    graph.updateSettings({
      input: {
        resolveDragClaimConflict(_event, claims) {
          phases.push(...claims.map((claim) => claim.phase));
          graph.stop();
          return claims[1];
        },
      },
    });

    send("pointerdown", 50);
    send("pointermove", 65);
    expect(phases).toEqual(["capture", "normal"]);
    expect(start).not.toHaveBeenCalled();
  });

  it("cancels the owner's drop if a release handler removes its source", () => {
    const end = jest.fn();
    const cancel = jest.fn();
    graph.on("dragstart", ({ claim }) => claim({ owner: "port", end, cancel }));
    graph.on("release", () => graph.blocks.deleteBlocks(["a"]));
    send("pointerdown", 50);
    send("pointermove", 65);
    send("pointerup", 65);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  });

  it("delivers release before block-drag-end for a default block drag", () => {
    graph.updateSettings({ canDrag: ECanDrag.ALL });
    const record = ({ type }: { type: string }): void => {
      events.push(type);
    };
    for (const name of ["press", "dragstart", "release", "block-drag-end"] as const) {
      graph.on(name, record);
    }

    send("pointerdown", 50);
    send("pointermove", 65);
    send("pointerup", 65);

    expect(events).toEqual(["press", "dragstart", "release", "block-drag-end"]);
  });

  it("cancels a default block drag when a release handler removes the block", () => {
    graph.updateSettings({ canDrag: ECanDrag.ALL });
    const ended = jest.fn();
    graph.on("block-drag-end", ended);
    graph.on("release", () => graph.blocks.deleteBlocks(["a"]));

    send("pointerdown", 50);
    send("pointermove", 65);
    expect(graph.dragService.$state.peek().isDragging).toBe(true);
    send("pointerup", 65);

    expect(graph.blocks.getBlockState("a")).toBeUndefined();
    expect(graph.dragService.$state.peek()).toMatchObject({ isDragging: false, cancelled: true });
    expect(ended).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("reports a late claim and leaves the accepted owner in control", () => {
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    const end = jest.fn();
    const late = jest.fn();
    let claimAfterDelivery = () => {};
    try {
      graph.on("dragstart", ({ claim }) => {
        claim({ owner: "port", end });
        claimAfterDelivery = () => claim({ owner: "late", start: late });
      });
      send("pointerdown", 50);
      send("pointermove", 60);
      claimAfterDelivery();
      send("pointerup", 60);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining("during event delivery"), "late");
      expect(end).toHaveBeenCalledTimes(1);
      expect(late).not.toHaveBeenCalled();
      expect(events).toEqual([]);
    } finally {
      warning.mockRestore();
    }
  });

  it.each(["touch", "pen"])("recognizes two %s taps with different contact IDs", (pointerType) => {
    click(50, { pointerType, pointerId: 7 });
    jest.advanceTimersByTime(350);
    click(53, { pointerType, pointerId: 9 });
    expect(events).toEqual(["click", "click", "dblclick"]);
  });

  it.each(["touch", "pen"])("delivers one %s longpress to the original target at the deadline", (pointerType) => {
    const contact = { pointerType, pointerId: 4 };
    const target = graph.blocks.getBlockState("a")!.getViewComponent()!;
    const held = jest.fn();
    target.on("longpress", held);
    graph.on("longpress", ({ type }) => events.push(type));
    graph.on("dragstart", ({ type }) => events.push(type));
    send("pointerdown", 50, contact);
    send("pointermove", 53, contact);
    jest.advanceTimersByTime(499);
    expect(held).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledTimes(1);
    expect(held.mock.calls[0][0].target).toBe(target);
    expect(held.mock.calls[0][0].event.type).toBe("pointerdown");
    expect(held.mock.calls[0][0].event.clientX).toBe(50);
    send("pointermove", 70, contact);
    jest.advanceTimersByTime(600);
    send("pointerup", 50, contact);
    expect(events).toEqual(["longpress"]);
  });

  it.each(["up", "move", "second", "cancel", "unmount", "stop"])("cancels the hold timer on %s", (reason) => {
    const contact = { pointerType: "touch", pointerId: 4 };
    const held = jest.fn();
    graph.on("longpress", held);
    send("pointerdown", 50, contact);
    jest.advanceTimersByTime(499);
    if (reason === "up") send("pointerup", 50, contact);
    if (reason === "move") send("pointermove", 54, contact);
    if (reason === "second") send("pointerdown", 150, { ...contact, pointerId: 5 });
    if (reason === "cancel") send("pointercancel", 50, contact);
    if (reason === "unmount") {
      graph.setEntities({ blocks: [], connections: [] });
      globalScheduler.performUpdate();
    }
    if (reason === "stop") graph.stop();
    jest.advanceTimersByTime(100);
    expect(held).not.toHaveBeenCalled();
  });

  it("keeps the pinch target and veto through a scene level change", () => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    const block = graph.blocks.getBlockState("a")!.getViewComponent()!;
    const phases: string[] = [];
    const target = jest.fn();
    block.on("pinch", (event) => {
      target(event.target);
      phases.push(event.phase);
      if (event.phase === "start") event.preventDefault();
    });
    const first = { pointerType: "touch", pointerId: 2 };
    const second = { pointerType: "touch", pointerId: 4 };
    send("pointerdown", 20, first);
    send("pointerdown", 80, second);
    graph.cameraService.set({ scale: 0.05 });
    const camera = graph.$camera.peek();
    send("pointermove", 100, second);
    send("pointerup", 100, second);
    send("pointermove", 22, first);
    send("pointerup", 22, first);
    expect(phases).toEqual(["start", "update", "end"]);
    expect(target.mock.calls.every(([node]) => node === block)).toBe(true);
    expect(graph.$camera.peek()).toBe(camera);
    expect(events).toEqual([]);
  });

  it.each([
    [{ x: 200 }, { x: 220, y: 37.5, scale: 0.25 }],
    [{ y: 65 }, { x: 180, y: 57.5, scale: 0.25 }],
    [{ scale: 1 }, { x: 180, y: 37.5, scale: 0.5 }],
  ])("continues a pinch from the latest camera after an external change to %j", (change, expected) => {
    const first = { pointerType: "touch", pointerId: 2 };
    const second = { pointerType: "touch", pointerId: 3 };
    send("pointerdown", 240, first);
    send("pointerdown", 400, second);
    send("pointermove", 320, second);
    expect(graph.$camera.peek()).toMatchObject({ x: 120, y: 25, scale: 0.5 });

    graph.cameraService.set(change);
    // The distance halves again and the midpoint moves from (280, 50) to (260, 50).
    send("pointermove", 280, second);
    expect(graph.$camera.peek()).toMatchObject(expected);
  });

  it("lets two fingers navigate after a block declines a drag", () => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    const pinch = jest.fn();
    graph.on("pinch", pinch);
    graph.on("dragstart", ({ preventDefault }) => preventDefault());
    const finger = { pointerType: "touch", pointerId: 5 };
    send("pointerdown", 50, finger);
    send("pointermove", 65, finger);
    send("pointerdown", 150, { ...finger, pointerId: 8 });
    expect(pinch).toHaveBeenCalledTimes(1);
    send("pointercancel", 150, { ...finger, pointerId: 8 });
  });

  it.each(["scene", "layer"])("keeps a pen ignored by the %s out of hit testing until its own release", (surface) => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    const finger = { pointerType: "touch", pointerId: 5 };
    const pen = { pointerType: "pen", pointerId: 8 };
    graph.on("dragstart", ({ claim }) => claim({ owner: "port" }));
    send("pointerdown", 50, finger);
    send("pointermove", 65, finger);
    if (surface === "layer") {
      root.addEventListener(
        "pointerdown",
        (event) => {
          graph.input.reserveSurfacePress(event, new AbortController().signal, () => {});
          event.stopImmediatePropagation();
        },
        { capture: true, once: true }
      );
    }
    send("pointerdown", 110, pen);
    send("pointerup", 65, finger);
    const hit = jest.spyOn(graph, "getElementOverPoint");
    send("pointermove", 140, pen);
    globalScheduler.performUpdate();
    expect(hit).not.toHaveBeenCalled();
    send("pointerup", 140, pen);
    send("pointermove", 142, { ...pen, buttons: 0 });
    jest.advanceTimersByTime(100);
    globalScheduler.performUpdate();
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it("lets a native control break a pending double click", () => {
    click(50);
    const button = root.appendChild(document.createElement("button"));
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", button: 0, bubbles: true }));
    click(50);
    expect(events).toEqual(["click", "click"]);
  });

  it("ignores a third finger and pen with no lookup and cancels pinch exactly once", () => {
    graph.updateSettings({ input: { touchPolicy: "editor" } });
    const snapshots: { phase: string; onGraph: boolean; ids: number[] }[] = [];
    graph.on("pinch", (event) => {
      snapshots.push({
        phase: event.phase,
        onGraph: event.target === graph,
        ids: event.pointers.map((p) => p.pointerId),
      });
    });
    const first = { pointerType: "touch", pointerId: 2 };
    const second = { pointerType: "touch", pointerId: 3 };
    send("pointerdown", 50, first);
    send("pointerdown", 150, second);
    const hit = jest.spyOn(graph, "getElementOverPoint");
    for (const other of [
      { ...first, pointerId: 4 },
      { pointerType: "pen", pointerId: 5 },
    ]) {
      send("pointerdown", 152, other);
      send("pointermove", 180, other);
      send("pointerup", 180, other);
    }
    send("pointercancel", 150, second);
    send("lostpointercapture", 150, second);
    send("pointermove", 70, first);
    send("pointerup", 70, first);
    expect(snapshots).toEqual([
      { phase: "start", onGraph: true, ids: [2, 3] },
      { phase: "cancel", onGraph: true, ids: [2, 3] },
    ]);
    expect(hit).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("accepts tap without passive touch hover and rejects compatibility mouse clicks", () => {
    const enter = jest.fn();
    graph.on("pointerenter", enter);
    const touch = { pointerType: "touch", pointerId: 3 };
    send("pointerenter", 50, touch);
    click(50, touch);
    for (const type of ["mousedown", "mouseup", "click", "dblclick", "mouseenter"]) {
      root.dispatchEvent(new MouseEvent(type, { clientX: 50, clientY: 50, bubbles: true }));
    }
    expect(enter).not.toHaveBeenCalled();
    expect(events).toEqual(["click"]);
    send("pointerenter", 50, { pointerType: "pen" });
    globalScheduler.performUpdate();
    expect(enter).toHaveBeenCalledTimes(1);
  });
});
