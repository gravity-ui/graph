import { Graph } from "../../../../graph";
import { globalScheduler } from "../../../../lib/Scheduler";
import type { ComponentDispatchEvent } from "../../../../lib/scene/Component";
import { GraphEvent } from "../../../../services/events/GraphEvent";
import { GraphEventDispatcher } from "../../../../services/events/GraphEventDispatcher";
import { hoveredTag, selectedTag } from "../../../../services/tags/builtinTags";
import { ECanDrag } from "../../../../store/settings";
import { hoverEvent, pointer, pointerRoot } from "../../../../test/pointer";
import { Block } from "../../blocks/Block";
import { Anchor } from "../index";
import type { TAnchorClass } from "../index";

function frames(): void {
  for (let i = 0; i < 6; i++) globalScheduler.performUpdate();
}

class HoverListener extends Anchor {
  protected override onMount(): void {
    this.listenEvents(["pointerenter", "pointerleave"]);
  }
}

class ObservedAnchor extends HoverListener {
  public readonly calls: string[] = [];
  public stopInHook = false;

  protected override onDispatchedEvent(event: ComponentDispatchEvent): void {
    super.onDispatchedEvent(event);
    if (event.type === "pointerenter" || event.type === "pointerleave") {
      this.calls.push(`hook:${event.type}`);
      if (this.stopInHook) event.stopPropagation();
    }
  }

  public override handleEvent(event: ComponentDispatchEvent): void {
    this.calls.push(`handler:${event.type}:${event.currentTarget === this}`);
    super.handleEvent(event);
  }
}

class CustomAnchor extends HoverListener {
  public readonly received: ComponentDispatchEvent[] = [];

  public override handleEvent(event: ComponentDispatchEvent): void {
    this.received.push(event);
    // Normal listeners consume events without storing hover state.
  }
}

describe("Anchor hover delivery", () => {
  let graph: Graph;
  let anchor: Anchor;
  let block: Block;

  function start(klass: TAnchorClass = Anchor): void {
    class CustomBlock extends Block {
      protected override getAnchorClass(): TAnchorClass {
        return klass;
      }
    }
    graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { CustomBlock } } }, pointerRoot());
    graph.setEntities({
      blocks: [
        {
          id: "a",
          is: "CustomBlock",
          name: "A",
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          anchors: [{ id: "out", blockId: "a", type: "OUT" }],
        },
      ],
      connections: [],
    });
    graph.start();
    graph.cameraService.set({ width: 1000, height: 800, scale: 0.5, x: 0, y: 0 });
    frames();
    const state = graph.blocks.getBlockState("a");
    const view = state?.getViewComponent();
    const anchorView = state?.getViewComponent()?.getAnchor("out");
    if (!(view instanceof Block) || !(anchorView instanceof Anchor)) throw new Error("Missing views");
    block = view;
    anchor = anchorView;
  }

  const tagged = (): boolean => graph.scene.tags.peekOf("anchor", anchor.getEntityId()).has(hoveredTag);
  const enter = () => hoverEvent("pointerenter", anchor);
  const leave = () => hoverEvent("pointerleave", anchor);

  afterEach(() => graph.unmount());

  it("sets the tag before normal delivery and applies the theme scale without a local hover state", () => {
    start(ObservedAnchor);
    const observed = anchor as ObservedAnchor;
    const event = GraphEvent.create("pointerenter", anchor, {
      relatedTarget: block,
      cause: "scene" as const,
      pointerPressed: false,
    });
    const seen: unknown[][] = [];
    anchor.on("pointerenter", (e) => {
      observed.calls.push("user");
      seen.push([e.target, e.currentTarget, e.relatedTarget, tagged(), "raised" in anchor.getState()]);
    });
    block.on("pointerenter", (e) => {
      observed.calls.push("block");
      seen.push([e.target, e.currentTarget, e.relatedTarget, tagged(), "raised" in anchor.getState()]);
    });
    const scale = () => {
      const element = graph.scene.store.get(anchor.getSceneElementId());
      return element && graph.scene.store.getStyles()[element.styleId].parts?.anchor?.scale;
    };
    const state = anchor.state;
    expect(anchor.getHitBox()[2]).toBe(Anchor.SIZE + 2 * Anchor.LINE_WIDTH);
    expect(anchor.dispatchEvent(event)).toBe(true);
    expect(observed.calls).toEqual(["hook:pointerenter", "handler:pointerenter:true", "user", "block"]);
    expect(seen).toEqual([
      [anchor, anchor, block, true, false],
      [anchor, block, block, true, false],
    ]);
    expect(event.currentTarget).toBeNull();
    frames();
    expect(scale()).toBe(Anchor.CANVAS_HOVER_FACTOR);
    expect(anchor.state).toBe(state);
    // The existing hit extent stays at its initial size when pointer hover changes raised.
    expect(anchor.getHitBox()[2]).toBe(Anchor.SIZE + 2 * Anchor.LINE_WIDTH);

    anchor.dispatchEvent(
      GraphEvent.create("pointerleave", anchor, {
        relatedTarget: block,
        cause: "scene" as const,
        pointerPressed: false,
      })
    );
    expect(graph.scene.tags.peekOf("block", "a").has(hoveredTag)).toBe(true);
    frames();
    expect(tagged()).toBe(false);
    expect(scale()).toBeUndefined();
    expect("raised" in anchor.state).toBe(false);
    expect(anchor.props.size).toBe(Anchor.SIZE);
    expect(anchor.getHitBox()[2]).toBe(Anchor.SIZE + 2 * Anchor.LINE_WIDTH);
  });

  it("rebuilds custom tag-dependent geometry once and keeps the original hit extent", () => {
    class TagGeometryAnchor extends Anchor {
      public static override readonly geometryTags = [hoveredTag, selectedTag];
      public builds = 0;

      protected override schematic() {
        this.builds++;
        const tags = this.context.graph.scene.tags.peekOf("anchor", this.getEntityId());
        const selected = this.getBlockState().isAnchorSelected(this.model.id);
        const r = (tags.has(hoveredTag) ? 6 : 4) + (selected ? 2 : 0);
        return [{ kind: "circle" as const, cx: 0, cy: 0, r }];
      }
    }
    start(TagGeometryAnchor);
    if (!(anchor instanceof TagGeometryAnchor)) throw new Error("Missing custom anchor");
    const geometry = () => graph.scene.store.get(anchor.getSceneElementId())?.primitives;
    const originalHit = [...anchor.getHitBox()];
    const local = anchor.state;
    const initial = anchor.builds;
    expect(geometry()).toContainEqual(expect.objectContaining({ kind: "circle", r: 4 }));
    anchor.dispatchEvent(enter());
    graph.api.setAnchorSelection("a", "out", true);
    globalScheduler.performUpdate();
    expect(anchor.builds).toBe(initial + 1);
    expect(geometry()).toContainEqual(expect.objectContaining({ kind: "circle", r: 8 }));
    expect(anchor.getHitBox()).toEqual(originalHit);
    expect(anchor.state).toBe(local);
    anchor.dispatchEvent(leave());
    globalScheduler.performUpdate();
    expect(geometry()).toContainEqual(expect.objectContaining({ kind: "circle", r: 6 }));
    expect(anchor.getHitBox()).toEqual(originalHit);
    graph.api.setAnchorSelection("a", "out", false);
    globalScheduler.performUpdate();
    expect(geometry()).toContainEqual(expect.objectContaining({ kind: "circle", r: 4 }));
  });

  it("keeps the normal phase lazy through disabled hover and direct removal of the self-listener", () => {
    start(ObservedAnchor);
    const observed = anchor as ObservedAnchor;
    anchor.setInteractive(false);
    frames();
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter"]);
    expect(tagged()).toBe(true);
    anchor.setInteractive(true);
    frames();
    anchor.dispatchEvent(leave());
    anchor.removeEventListener("pointerenter", anchor);
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual([
      "hook:pointerenter",
      "hook:pointerleave",
      "handler:pointerleave:true",
      "hook:pointerenter",
    ]);
    expect("raised" in anchor.getState()).toBe(false);
  });

  it("can remove a mounted self-listener and reattach it in subscription order, without duplication", () => {
    start(ObservedAnchor);
    const observed = anchor as ObservedAnchor;
    anchor.addEventListener("pointerenter", anchor);
    const removeUser = anchor.on("pointerenter", () => observed.calls.push(`user:${tagged()}`));
    anchor.removeEventListener("pointerenter", anchor);
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "user:true"]);
    expect(tagged()).toBe(true);
    expect("raised" in anchor.getState()).toBe(false);

    const remove = anchor.addEventListener("pointerenter", anchor);
    anchor.listenEvents(["pointerenter"], anchor);
    observed.calls.length = 0;
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "user:true", "handler:pointerenter:true"]);
    expect("raised" in anchor.getState()).toBe(false);
    anchor.dispatchEvent(leave());
    remove();
    removeUser();
    observed.calls.length = 0;
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter"]);
    expect("raised" in anchor.getState()).toBe(false);
  });

  it("delivers hover to a self-listener before or after regular listeners in registration order", () => {
    start(ObservedAnchor);
    const observed = anchor as ObservedAnchor;
    const user = () => observed.calls.push("user");
    anchor.on("pointerenter", user);
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "handler:pointerenter:true", "user"]);
    anchor.dispatchEvent(leave());
    anchor.removeEventListener("pointerenter", anchor);
    observed.calls.length = 0;
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "user"]);
    expect(tagged()).toBe(true);
    const remove = anchor.addEventListener("pointerenter", anchor);
    observed.calls.length = 0;
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "user", "handler:pointerenter:true"]);
    remove();
    anchor.dispatchEvent(leave());
    observed.calls.length = 0;
    anchor.dispatchEvent(enter());
    expect(observed.calls).toEqual(["hook:pointerenter", "user"]);
  });

  it("keeps subclass handleEvent and normal listener removal independent from tag updates", () => {
    start(CustomAnchor);
    const custom = anchor as CustomAnchor;
    const controller = new AbortController();
    const once = { handleEvent: jest.fn() };
    const abortable = jest.fn();
    anchor.on("pointerenter", once, { once: true });
    anchor.on("pointerenter", abortable, { signal: controller.signal });
    const first = enter();
    anchor.dispatchEvent(first);
    controller.abort();
    anchor.dispatchEvent(leave());
    const second = enter();
    anchor.dispatchEvent(second);
    expect(custom.received.map((e) => e.type)).toEqual(["pointerenter", "pointerleave", "pointerenter"]);
    expect(tagged()).toBe(true);
    expect("raised" in anchor.getState()).toBe(false);
    expect(once.handleEvent.mock.calls).toEqual([[first]]);
    expect(abortable.mock.calls).toEqual([[first]]);
  });

  it("binds an instance-field receiver at mount and removes it independently of tag delivery", () => {
    class FieldAnchor extends HoverListener {
      public override handleEvent = jest.fn();
    }
    start(FieldAnchor);
    anchor.dispatchEvent(enter());
    expect("raised" in anchor.getState()).toBe(false);
    expect((anchor as FieldAnchor).handleEvent).toHaveBeenCalledTimes(1);
    anchor.removeEventListener("pointerleave", anchor);
    anchor.dispatchEvent(leave());
    expect((anchor as FieldAnchor).handleEvent).toHaveBeenCalledTimes(1);
    expect("raised" in anchor.getState()).toBe(false);
    expect(tagged()).toBe(false);
  });

  it("lets the hook stop delivery, but a normal listener stops only propagation to ancestors", () => {
    start(ObservedAnchor);
    const observed = anchor as ObservedAnchor;
    const later = jest.fn();
    const parent = jest.fn();
    anchor.on("pointerenter", (event) => {
      event.stopPropagation();
      event.preventDefault();
    });
    anchor.on("pointerenter", later);
    block.on("pointerenter", parent);
    observed.stopInHook = true;
    expect(anchor.dispatchEvent(enter())).toBe(false);
    expect(observed.calls).toEqual(["hook:pointerenter"]);
    expect(tagged()).toBe(true);
    expect("raised" in anchor.getState()).toBe(false);
    expect(later).not.toHaveBeenCalled();
    observed.stopInHook = false;
    const event = enter();
    expect(anchor.dispatchEvent(event)).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect("raised" in anchor.getState()).toBe(false);
    expect(later).toHaveBeenCalledWith(event);
    expect(parent).not.toHaveBeenCalled();
  });

  it("runs only the tag hook when pointer interaction is disabled", () => {
    start(ObservedAnchor);
    anchor.setInteractive(false);
    frames();
    const listener = jest.fn();
    const parent = jest.fn();
    anchor.on("pointerenter", listener);
    block.on("pointerenter", parent);
    anchor.dispatchEvent(enter());
    frames();
    expect(tagged()).toBe(true);
    expect("raised" in anchor.state).toBe(false);
    expect(anchor.props.size).toBe(Anchor.SIZE);
    expect(anchor.getHitBox()[2]).toBe(Anchor.SIZE + 2 * Anchor.LINE_WIDTH);
    expect(listener).not.toHaveBeenCalled();
    expect(parent).toHaveBeenCalledTimes(1);
    anchor.dispatchEvent(leave());
    expect(tagged()).toBe(false);
  });

  it("preserves graph hover cancellation before either anchor delivery phase", () => {
    start(ObservedAnchor);
    const dispatcher = new GraphEventDispatcher(graph);
    const after = jest.fn();
    dispatcher.on("pointerenter", (event) => event.preventDefault(), { once: true });
    dispatcher.on("pointerenter", after, { afterDispatch: true });
    const detail = { target: anchor, relatedTarget: block, cause: "scene" as const, pointerPressed: false };
    dispatcher.dispatchHover("pointerenter", detail);
    expect(tagged()).toBe(false);
    expect("raised" in anchor.getState()).toBe(false);
    expect((anchor as ObservedAnchor).calls).toEqual([]);
    expect(after).toHaveBeenCalledWith(expect.objectContaining({ defaultPrevented: true }));
    dispatcher.dispatchHover("pointerenter", detail);
    expect(tagged()).toBe(true);
    expect("raised" in anchor.getState()).toBe(false);
  });

  it.each([false, true])("starts the first touch drag at an anchor (connection tool claims it: %s)", (claimed) => {
    start();
    graph.updateSettings({ canDrag: ECanDrag.ALL });
    const press = jest.fn();
    const claimStart = jest.fn();
    const claimEnd = jest.fn();
    const blockStart = jest.spyOn(block, "handleDragStart");
    const blockEnd = jest.spyOn(block, "handleDragEnd");
    graph.on("press", press, { capture: true });
    // A connection editing layer can claim dragstart using the anchor's owned port.
    if (claimed) {
      graph.on("dragstart", (event) => {
        if (event.target === anchor && anchor.getPorts()[0].owner === anchor) {
          event.claim({ owner: "connection tool", start: claimStart, end: claimEnd });
        }
      });
    }
    const { x, y } = anchor.getPosition();
    const point = { pointerType: "touch", clientX: x * 0.5, clientY: y * 0.5 };
    const moved = { ...point, clientX: point.clientX + 30 };
    expect(graph.input.$hoveredComponent.peek()).toBeUndefined();
    pointer(graph, "pointerdown", point);
    expect(press).toHaveBeenCalledTimes(1);
    expect(press).toHaveBeenCalledWith(expect.objectContaining({ target: anchor }));
    pointer(graph, "pointermove", { ...moved, buttons: 1 });
    pointer(graph, "pointerup", moved);
    expect(claimStart).toHaveBeenCalledTimes(claimed ? 1 : 0);
    expect(claimEnd).toHaveBeenCalledTimes(claimed ? 1 : 0);
    expect(blockStart).toHaveBeenCalledTimes(claimed ? 0 : 1);
    expect(blockEnd).toHaveBeenCalledTimes(claimed ? 0 : 1);
  });
});
