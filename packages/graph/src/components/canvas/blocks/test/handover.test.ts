import { Graph } from "../../../../graph";
import type { GraphHoverEvents } from "../../../../graphEvents";
import { globalScheduler } from "../../../../lib/Scheduler";
import { entityKey } from "../../../../services/tags/TagStore";
import { hoveredTag } from "../../../../services/tags/builtinTags";
import { anchorEntityId } from "../../../../store/anchor/anchorEntityId";
import { pointer, pointerRoot } from "../../../../test/pointer";
import { Anchor } from "../../anchors";
import { Block } from "../Block";
import type { TBlock } from "../Block";

const block = (id: string, x: number, is = "Block"): TBlock => ({
  id,
  is,
  name: id,
  x,
  y: 100,
  width: 200,
  height: 100,
  anchors: [{ id: "out", blockId: id, type: "OUT" }],
});

/** One graph frame: layers, the scene and the frame-end listeners. */
function frame(): void {
  globalScheduler.performUpdate();
}

describe("the handover to HTML (delegateRender)", () => {
  let graph: Graph;
  let root: HTMLDivElement;
  const view = (id: string): Block => {
    const component = graph.rootStore.blocksList.getBlockState(id)?.getViewComponent();
    if (!component) throw new Error(`no view for ${id}`);
    return component;
  };
  const element = (id: string): ReturnType<Graph["scene"]["store"]["get"]> =>
    graph.scene.store.get(entityKey("block", id));
  const at = (scale: number): void => graph.cameraService.set({ x: 0, y: 0, scale });

  beforeEach(() => {
    root = pointerRoot();
    Object.defineProperties(root, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
    graph = new Graph({ settings: { useBlocksAnchors: true } }, root);
    graph.start();
    at(1);
    graph.setEntities({ blocks: [block("a", 100)], connections: [] });
    for (let i = 0; i < 5; i++) frame();
  });

  afterEach(() => graph.unmount());

  it("hides a block an HTML view holds at the detailed level, with its anchors, and keeps its hit box", () => {
    const release = view("a").delegateRender({ canvasVisible: false });
    frame();
    expect(element("a")?.hidden).toBe(true);
    const [anchor] = graph.scene.store.childrenOf(entityKey("block", "a"));
    expect(anchor !== undefined && graph.scene.store.isDrawnHidden(anchor)).toBe(true);
    expect([view("a").isHeldByHtml(), view("a").isRenderDelegated(), view("a").isShownOutsideScene()]).toEqual([
      true,
      true,
      true,
    ]);
    // `hidden` is no longer the handover's flag.
    expect(view("a").isHiddenForOtherReason()).toBe(false);
    expect(graph.getElementOverPoint({ x: 150, y: 150 })).toBe(view("a"));
    release();
    frame();
    expect(element("a")?.hidden).toBe(false);
    expect((view("a") as unknown as { htmlViews?: unknown }).htmlViews).toBeUndefined();
  });

  it("draws it in the first frame after the level leaves detailed, and hides it when the level returns", () => {
    view("a").delegateRender({ canvasVisible: false });
    frame();
    at(0.5);
    frame();
    expect(element("a")?.hidden).toBe(false);
    expect([view("a").isHeldByHtml(), view("a").isRenderDelegated()]).toEqual([false, false]);
    at(1);
    frame();
    expect(element("a")?.hidden).toBe(true);
  });

  it("keeps drawing while the views ask for canvasVisible, and hides it while any view does not", () => {
    const visible = view("a").delegateRender({ canvasVisible: true });
    frame();
    expect(element("a")?.hidden).toBe(false);
    expect([view("a").isHeldByHtml(), view("a").isRenderDelegated()]).toEqual([true, false]);
    const hidden = view("a").delegateRender({ canvasVisible: false });
    frame();
    expect(element("a")?.hidden).toBe(true);
    hidden();
    frame();
    expect(element("a")?.hidden).toBe(false);
    visible();
  });

  it("stays handed over while any view holds it; a release runs once", () => {
    const first = view("a").delegateRender({ canvasVisible: false });
    const second = view("a").delegateRender({ canvasVisible: false });
    first();
    first();
    frame();
    expect(element("a")?.hidden).toBe(true);
    second();
    frame();
    expect(element("a")?.hidden).toBe(false);
  });

  it("keeps the low-level setRenderDelegated switch, without the level rule", () => {
    view("a").setRenderDelegated(true);
    at(0.5);
    frame();
    expect(element("a")?.hidden).toBe(true);
    expect([view("a").isRenderDelegated(), view("a").isHeldByHtml()]).toEqual([true, false]);
    view("a").setRenderDelegated(false);
    frame();
    expect(element("a")?.hidden).toBe(false);
  });

  it("updates the scene title while HTML draws the block", () => {
    view("a").delegateRender({ canvasVisible: false });
    frame();
    graph.api.updateBlock({ id: "a", name: "renamed" });
    frame();
    const texts = (element("a")?.primitives ?? []).flatMap((primitive) =>
      primitive.kind === "text" ? [primitive.text] : []
    );
    expect(texts).toContain("renamed");
  });

  it("emits the graph's click on the anchor when its HTML is clicked at the detailed level", () => {
    // The anchor's point: the OUT anchor of "a", at (300, 188); at scale 1 and the origin, world = client.
    const html = document.createElement("div");
    root.appendChild(html);
    const targets: unknown[] = [];
    const off = graph.on("click", (event) => {
      targets.push(event.target);
    });
    const click = (): void => {
      for (const type of ["pointerdown", "pointerup"]) {
        pointer(html, type, { clientX: 300, clientY: 188 });
      }
    };
    const anchor = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    click();
    // Without an HTML view nothing shows the anchor at the detailed level: the block is the target.
    expect(targets.length === 1 && targets[0] === view("a")).toBe(true);
    view("a").delegateRender({ canvasVisible: false });
    frame();
    click();
    expect(targets[1]).toBe(anchor);
    off();
  });

  it("registers a view that keeps the canvas drawn: the block is drawn and its anchors are hit", () => {
    const release = view("a").delegateRender({ canvasVisible: true });
    frame();
    expect(element("a")?.hidden).toBe(false);
    expect([view("a").isHeldByHtml(), view("a").isShownOutsideScene()]).toEqual([true, true]);
    const anchor = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    expect(graph.getElementOverPoint({ x: 300, y: 188 })).toBe(anchor);
    release();
  });

  it("finds the target again when the hold is released during a drag, at the drag's release", () => {
    const release = view("a").delegateRender({ canvasVisible: false });
    frame();
    const anchor = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    if (!anchor) throw new Error("no anchor");
    const block = view("a");
    const nameOf = (target: unknown): string => {
      if (target === anchor) return "anchor";
      return target === block ? "block" : "none";
    };
    const log: string[] = [];
    const record =
      (who: string) =>
      (event: GraphHoverEvents[keyof GraphHoverEvents]): void => {
        log.push(`${who}:${event.type}:${nameOf(event.target)}`);
      };
    anchor.addEventListener("pointerleave", record("anchor"));
    block.addEventListener("pointerenter", record("block"));
    block.addEventListener("pointerleave", record("block"));
    const tagged = (): boolean[] => [
      graph.scene.tags.peekOf("block", "a").has(hoveredTag),
      graph.scene.tags.peekOf("anchor", anchorEntityId("a", "out")).has(hoveredTag),
    ];
    // Scale 1 at the origin: world = client. Entering the anchor straight from outside: its enter bubbles to the block.
    // No leave comes first: the first entry has no old side.
    pointer(graph, "pointermove", { clientX: 300, clientY: 188 });
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    expect(log).toEqual(["block:pointerenter:anchor"]);
    expect(tagged()).toEqual([true, true]);
    log.splice(0);
    // A drag holds the capture while the HTML view lets the block go.
    pointer(graph, "pointerdown", { clientX: 300, clientY: 188 });
    graph.input.hover.captureEvents(anchor);
    release();
    for (let i = 0; i < 3; i++) frame();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    expect(log).toEqual([]);
    // Releasing the capture finds the target again without another move.
    pointer(graph, "pointerup", { clientX: 300, clientY: 188 });
    graph.input.hover.releaseCapture();
    for (let i = 0; i < 3; i++) frame();
    // Detailed without a view: the anchor is not shown, so not hit. The block stays tagged throughout (В1).
    expect(graph.input.$hoveredComponent.value).toBe(block);
    expect(log).toEqual(["anchor:pointerleave:anchor", "block:pointerleave:anchor", "block:pointerenter:block"]);
    expect(tagged()).toEqual([true, false]);
  });

  it("lets a held retarget wait until its last release (holdRetarget, while HTML views mount)", () => {
    const release = view("a").delegateRender({ canvasVisible: false });
    frame();
    const anchor = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    pointer(graph, "pointermove", { clientX: 300, clientY: 188 });
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    const first = graph.input.hover.holdRetarget();
    // At the detailed level the anchor goes when the view lets go. Move over the block while the retarget is held.
    release();
    pointer(graph, "pointermove", { clientX: 299, clientY: 188 });
    frame();
    // Taken a frame later, so a release, not its bound, ends it below.
    const second = graph.input.hover.holdRetarget();
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    first();
    first();
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    second();
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(view("a"));
  });

  it("keeps the anchor targeted while an external renderer takes over at a new level", () => {
    at(0.5);
    frame();
    const blockView = view("a");
    const anchor = blockView.getAnchor("out");
    pointer(graph, "pointermove", { clientX: 150, clientY: 94 });
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);

    let finish: (() => void) | undefined;
    let beginAgain: (() => void) | undefined;
    const prepare = jest.fn();
    const unsubscribe = graph.scene.onLevelRenderHandover((level, begin) => {
      prepare(level);
      if (level !== "detailed") return;
      beginAgain = begin;
      finish = begin();
    });
    expect(prepare).not.toHaveBeenCalled();
    graph.cameraService.set({ x: -1 });
    frame();
    expect(prepare).not.toHaveBeenCalled();

    const leave = jest.fn();
    graph.on("pointerleave", leave);
    graph.cameraService.set({ x: -150, y: -94, scale: 1 });
    frame();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(graph.getElementOverPoint({ x: 300, y: 188 })).toBe(blockView);
    expect(graph.input.$hoveredComponent.value).toBe(anchor);

    const release = blockView.delegateRender({ canvasVisible: false });
    finish?.();
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    expect(leave).not.toHaveBeenCalled();

    // Reusing the callback at the same level cannot hold the next pointer move.
    release();
    beginAgain?.();
    pointer(graph, "pointermove", { clientX: 149, clientY: 94 });
    frame();
    expect(graph.input.$hoveredComponent.value).toBe(blockView);
    unsubscribe();
  });

  it("bounds a retarget hold that is never released: its last frame's end releases it and serves the request", () => {
    const release = view("a").delegateRender({ canvasVisible: false });
    frame();
    const anchor = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    pointer(graph, "pointermove", { clientX: 300, clientY: 188 });
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value).toBe(anchor);
    const expired = jest.fn();
    graph.input.hover.holdRetarget(expired);
    release();
    pointer(graph, "pointermove", { clientX: 299, clientY: 188 });
    // RETARGET_HOLD_FRAMES = 3: the first two frame ends wait, the third releases the hold and retargets.
    frame();
    frame();
    expect([graph.input.$hoveredComponent.value === anchor, expired.mock.calls.length]).toEqual([true, 0]);
    frame();
    expect([graph.input.$hoveredComponent.value === view("a"), expired.mock.calls.length]).toEqual([true, 1]);
    for (let i = 0; i < 3; i++) frame();
    expect(expired).toHaveBeenCalledTimes(1);
  });
});

describe("presentation and pointer targets", () => {
  class Switching extends Block {
    protected override describeAnchor() {
      return Anchor.create({}, { lod: this.model.name === "hidden" ? [] : ["detailed", "schematic"] });
    }
  }
  class HtmlOnly extends Block {
    protected override describeAnchor() {
      return Anchor.create({}, { lod: ["detailed"] });
    }
  }
  function start(klass: typeof HtmlOnly | typeof Switching, scale: number) {
    const root = pointerRoot();
    Object.defineProperties(root, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
    const graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { Block: klass } } }, root);
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale });
    graph.setEntities({ blocks: [block("a", 100)], connections: [] });
    frame();
    frame();
    const card = graph.getBlockComponent("a"),
      pin = card?.getAnchor("out");
    if (!pin || !card) throw Error("missing port");
    return { graph, card, pin };
  }
  it.each([true, false])("retains HTML input on a level with no stock dot, canvasVisible=%s", (canvasVisible) => {
    const { graph, card, pin } = start(HtmlOnly, 1);
    try {
      const at = () => graph.getElementOverPoint(pin.getPosition());
      expect(at()).toBe(card);
      const release = card.delegateRender({ canvasVisible });
      frame();
      expect(at()).toBe(pin);
      graph.cameraService.set({ scale: 0.5 });
      frame();
      expect(at()).not.toBe(pin);
      release();
    } finally {
      graph.unmount();
    }
  });
  it("rechecks a stationary pointer and cancels a held press when only the mask changes", () => {
    const { graph, pin } = start(Switching, 0.5);
    try {
      const coords = { clientX: 150, clientY: 94 };
      const events: string[] = [];
      pin.on("pointerenter", () => {
        events.push("enter");
      });
      pin.on("pointerleave", () => {
        events.push("leave");
      });
      pin.on("click", () => {
        events.push("click");
      });
      pointer(graph, "pointermove", coords);
      frame();
      expect(graph.input.$hoveredComponent.peek()).toBe(pin);
      graph.api.updateBlock({ id: "a", name: "hidden" });
      frame();
      expect(graph.input.$hoveredComponent.peek()).not.toBe(pin);
      expect(pin.tags.has(hoveredTag)).toBe(false);
      graph.api.updateBlock({ id: "a", name: "open" });
      frame();
      expect(graph.input.$hoveredComponent.peek()).toBe(pin);
      expect(events).toEqual(["enter", "leave", "enter"]);
      pointer(graph, "pointerdown", coords);
      graph.api.updateBlock({ id: "a", name: "hidden" });
      frame();
      graph.api.updateBlock({ id: "a", name: "open" });
      frame();
      pointer(graph, "pointerup", coords);
      frame();
      expect(events).not.toContain("click");
    } finally {
      graph.unmount();
    }
  });
});
