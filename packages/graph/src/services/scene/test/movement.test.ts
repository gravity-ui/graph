import { batch } from "@preact/signals-core";

import { Anchor, TAnchorProps } from "../../../components/canvas/anchors";
import { Block } from "../../../components/canvas/blocks/Block";
import { NEAR, anchored, frames } from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { BlockConnection } from "../../../components/canvas/connections/BlockConnection";
import { Graph } from "../../../graph";
import { prepare } from "../../../lib/scene/lifecycle";
import { ECanDrag } from "../../../store/settings";
import { pointer, pointerRoot } from "../../../test/pointer";

class Pin extends Anchor<TAnchorProps, { value: number }> {
  public override state = { value: 0 };
  public edit(value: number) {
    this.setState({ value });
  }
}
class Card extends Block {
  public reconciles = 0;
  protected override updateChildren() {
    this.reconciles++;
    return [...(super.updateChildren() ?? [])];
  }
  protected override getAnchorClass() {
    return Pin;
  }
}
class Edge extends BlockConnection {
  public routes = 0;
  protected override readConnectionPoints() {
    this.routes++;
    super.readConnectionPoints();
  }
}

const edge = { id: "c", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" };
const input = () => ({ blocks: [anchored("a", 80), anchored("b", 470)], connections: [edge] });

describe("live model, layout and drag delivery", () => {
  let graph: Graph;
  function mount(canDrag = ECanDrag.ALL) {
    graph = new Graph(
      {
        settings: {
          canDrag,
          useBlocksAnchors: true,
          input: { dragThreshold: 0 },
          blockComponents: { Block: Card },
          connection: Edge,
        },
      },
      pointerRoot()
    );
    graph.setEntities(input());
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
    frames(3);
    const a = graph.blocks.getBlockState("a"),
      b = graph.blocks.getBlockState("b"),
      c = graph.connections.getConnectionState("c");
    const card = a?.getViewComponent(),
      pin = card?.getAnchor("out"),
      line = c?.getViewComponent();
    if (!a || !b || !c || !(card instanceof Card) || !(line instanceof Edge) || !(pin instanceof Pin))
      throw Error("missing parts");
    return { a, b, c, card, pin, line, port: pin.port };
  }
  afterEach(() => {
    graph?.unmount();
    jest.restoreAllMocks();
  });

  it("applies early local state and later owner props once, with both ends ready before routing", () => {
    const { a, b, c, card, pin, line } = mount();
    const before = line.routes;
    const owner = jest.spyOn(card, prepare),
      child = jest.spyOn(pin, prepare),
      route = jest.spyOn(line, prepare);
    function calls() {
      return [owner.mock.calls.length, child.mock.calls.length, route.mock.calls.length];
    }
    const names: string[] = [];
    const off = a.$state.subscribe((s) => names.push(s.name));
    pin.edit(1);
    batch(() => {
      a.updateXY(100, 100);
      a.updateXY(120, 100);
      b.updateXY(520, 100);
      a.updateAnchors(a.$anchors.value.map((p) => (p.id === "out" ? { ...p, index: 2 } : p)));
      a.setName("new");
    });
    expect(names).toEqual(["a", "new"]);
    expect(card.model.name).toBe("a");
    expect(calls()).toEqual([0, 0, 0]);
    frames(1);
    expect(calls()).toEqual([1, 1, 1]);
    expect(owner.mock.invocationCallOrder[0]).toBeLessThan(child.mock.invocationCallOrder[0]);
    expect(child.mock.invocationCallOrder[0]).toBeLessThan(route.mock.invocationCallOrder[0]);
    expect(card.model.name).toBe("new");
    expect(card.getAnchor("out")).toBe(pin);
    expect(pin.state.value).toBe(1);
    expect(pin.model.index).toBe(2);
    expect(line.routes).toBe(before + 1);
    const pos = pin.getPosition();
    expect(line.connectionPoints).toEqual([pos, c.$targetPortState.peek().getPoint()]);
    expect(pin.getSceneElementView()).toMatchObject(pos);
    expect(graph.getElementOverPoint(pos)).toBe(pin);
    frames(1);
    expect(calls()).toEqual([1, 1, 1]);
    off();
  });

  it("reuses local primitives without child reconciliation and ignores the former endpoint", () => {
    const { a, c, card, pin, port, line } = mount();
    const count = card.reconciles;
    const before = [card.getSceneElementView()?.primitives, pin.getSceneElementView()?.primitives];
    a.updateXY(118, 134);
    frames(1);
    expect(card.reconciles).toBe(count);
    expect(card.getSceneElementView()?.primitives).toBe(before[0]);
    expect(pin.getSceneElementView()?.primitives).toBe(before[1]);
    expect(line.connectionPoints?.[0]).toEqual({ x: 318, y: 222 });
    graph.api.updateConnection("c", { sourceAnchorId: "in", label: "edited" });
    frames(1);
    expect(c.$sourcePortState.peek()).toBe(card.getAnchorPort("in"));
    expect(line.model.label).toBe("edited");
    expect(port.observers.has(c)).toBe(false);
    const routes = line.routes;
    port.setPoint(400, 190);
    frames(1);
    expect(line.routes).toBe(routes);
    expect(graph.getElementOverPoint({ x: 400, y: 190 })).toBe(pin);
  });

  it("keeps a style or visibility change separate from endpoint work", () => {
    const { a, b, c, line } = mount();
    const routes = line.routes;
    batch(() => {
      a.requestHidden(true);
      b.requestHidden(true);
    });
    frames(1);
    expect(c.$hidden.peek()).toBe(true);
    expect(line.getSceneElementView()?.hidden).toBe(true);
    expect(line.routes).toBe(routes);
    a.requestHidden(false);
    frames(1);
    expect(line.getSceneElementView()?.hidden).toBe(false);
    expect(line.routes).toBe(routes);
  });

  it("applies model writes even if a public subscriber throws and replaces stale queued instances", () => {
    const { a, card, pin, port, c, line } = mount();
    const off = a.$state.subscribe((row) => {
      if (row.name === "observer") throw Error("listener");
    });
    expect(() => a.setName("observer")).toThrow("listener");
    off();
    frames(1);
    expect(card.model.name).toBe("observer");
    const old = jest.spyOn(line, prepare);
    pin.edit(9);
    c.updateConnection({ label: "stale" });
    a.updateXY(251, 170);
    graph.setEntities({});
    graph.setEntities(input());
    frames(1);
    expect(old).not.toHaveBeenCalled();
    expect(pin.isMounted()).toBe(false);
    expect(port.observers.has(c)).toBe(false);
    const next = graph.blocks.getBlockState("a")?.getViewComponent()?.getAnchor("out");
    expect(next).toBeInstanceOf(Pin);
    expect(next).not.toBe(pin);
    expect(next?.state).toEqual({ value: 0 });
    expect(graph.getElementOverPoint({ x: 280, y: 188 })).toBe(next);
    expect(graph.getElementOverPoint({ x: 451, y: 258 })).not.toBe(pin);
    const current = graph.connections.getConnectionState("c")?.getViewComponent();
    expect(current).not.toBe(line);
    expect(current?.model.label).toBeUndefined();
    expect(current?.connectionPoints?.[0]).toEqual({ x: 280, y: 188 });
  });

  const press = (type: string, x: number) =>
    pointer(type === "pointerdown" ? graph : document, type, {
      clientX: x,
      clientY: 75,
      buttons: type === "pointerup" ? 0 : 1,
      button: type === "pointermove" ? -1 : 0,
    });

  it("skips snapshots only for unobserved drag and flushes pending geometry at pointerup", () => {
    const { a, b } = mount();
    graph.api.selectBlocks(["a", "b"], true);
    frames(2);
    const copy = jest.spyOn(b, "asTBlock"),
      shallow = jest.spyOn(b, "asTBlockShallow");
    const selection = jest.spyOn(b, "isSelected");
    const framesSeen: string[][] = [];
    graph.on("blocks-geometry-change", (e) => framesSeen.push(e.blocks.map((x) => x.id + "@" + x.x)));
    press("pointerdown", 85);
    press("pointermove", 110);
    expect([a.x, b.x]).toEqual([130, 520]);
    expect(framesSeen).toEqual([]);
    press("pointerup", 110);
    expect(framesSeen).toEqual([["a@130", "b@520"]]);
    expect(copy).not.toHaveBeenCalled();
    expect(shallow).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
    frames(2);
    expect(framesSeen).toHaveLength(1);
  });

  it("rechecks every phase and listener after cancellation, one-shot delivery and dynamic installation", () => {
    const { a } = mount(ECanDrag.ONLY_SELECTED);
    graph.api.selectBlocks(["a"], true);
    frames(1);
    const seen: string[] = [];
    graph.on(
      "block-drag-start",
      (e) => {
        seen.push("start");
        if (e.block.anchors) e.block.anchors.length = 0;
        graph.on(
          "block-drag",
          (ev) => {
            seen.push("prevent");
            ev.preventDefault();
          },
          { capture: true, once: true }
        );
      },
      { afterDispatch: true }
    );
    graph.on(
      "block-change",
      (e) => {
        seen.push("change");
        e.preventDefault();
      },
      { once: true }
    );
    graph.on("block-drag-end", (e) => seen.push("end:" + e.block.x), { capture: true });
    press("pointerdown", 85);
    press("pointermove", 110);
    expect(a.x).toBe(80);
    expect(a.$anchors.peek()).toHaveLength(2);
    press("pointermove", 120);
    expect(a.x).toBe(80);
    press("pointermove", 125);
    expect(a.x).toBe(160);
    press("pointerup", 125);
    expect(seen).toEqual(["start", "prevent", "change", "end:160"]);
  });

  it("preserves overridden dispatch and ignores an aborted listener", () => {
    const { a } = mount();
    const listener = jest.fn();
    const abort = new AbortController();
    graph.on("block-change", listener, { signal: abort.signal });
    abort.abort();
    const dispatch = jest.spyOn(graph, "emit");
    a.updateXY(144, 112);
    expect(listener).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith("block-change", { block: expect.objectContaining({ id: "a", x: 80 }) });
    expect(a.x).toBe(144);
  });

  it("drops the last reference to a shared port before notifying a throwing observer", () => {
    const { a, c, port, card, line } = mount();
    const onOwner = jest.spyOn(card, "performRender"),
      onLine = jest.spyOn(line, "performRender");
    a.setName("renamed");
    c.updateConnection({ targetBlockId: "a", targetAnchorId: "out" });
    frames(1);
    expect(onOwner).toHaveBeenCalled();
    expect(onLine).toHaveBeenCalled();
    c.updateConnection({ sourceAnchorId: "in" });
    frames(1);
    expect(port.observers.has(c)).toBe(true);
    const stop = c.$state.subscribe((r) => {
      if (r.targetBlockId === "b") throw new Error("endpoint");
    });
    expect(() => c.updateConnection({ targetBlockId: "b", targetAnchorId: "in" })).toThrow("endpoint");
    stop();
    expect(port.observers.has(c)).toBe(false);
    frames(1);
    expect(line.connectionPoints?.map((p) => p.x)).toEqual([80, 470]);
    c.updateConnection({ sourceAnchorId: "out" });
    frames(1);
    expect(port.observers.has(c)).toBe(true);
    graph.setEntities({});
    frames(1);
    expect(port.observers.has(c)).toBe(false);
  });

  it("keeps a resolved ownerless endpoint restored during notification", () => {
    const { c, line } = mount();
    c.updateConnection({ sourcePortId: "s", targetPortId: "t" });
    const source = c.$sourcePortState.peek(),
      target = c.$targetPortState.peek();
    source.updatePort({ x: 90, y: 90, lookup: false });
    target.updatePort({ x: 340, y: 130, lookup: false });
    frames(1);
    const stop = c.$state.subscribe((r) => {
      if (r.sourcePortId === "tmp") c.updateConnection({ sourcePortId: "s" });
    });
    c.updateConnection({ sourcePortId: "tmp" });
    stop();
    frames(1);
    expect(c.$sourcePortState.peek()).toBe(source);
    expect(line.connectionPoints).toEqual([
      { x: 90, y: 90 },
      { x: 340, y: 130 },
    ]);
    expect(graph.rootStore.connectionsList.getPort("tmp")).toBeUndefined();
  });

  it("disposes all ports and scene records despite a throwing port observer", () => {
    const { card } = mount();
    const first = card.getInputPort(),
      second = card.getOutputPort();
    const off = first.$state.subscribe((r) => {
      if (r.lookup) throw Error("released input");
    });
    const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    let thrown = false;
    try {
      graph.setEntities({});
      frames(1);
    } catch (error) {
      expect(String(error)).toContain("released input");
      thrown = true;
    } finally {
      off();
    }
    expect(thrown || logged.mock.calls.flat().some((error) => String(error).includes("released input"))).toBe(true);
    frames(2);
    expect(first.owner).toBeUndefined();
    expect(second.owner).toBeUndefined();
    expect(graph.rootStore.connectionsList.getPort(first.id)).toBeUndefined();
    expect(graph.scene.store.size).toBe(0);
    expect(graph.getElementOverPoint({ x: 110, y: 150 })).not.toBe(card);
  });

  it("reads a mount-time write without calling an extension during construction", () => {
    class Initial extends Card {
      #ready = true;
      public override performRender() {
        if (!this.#ready) throw Error("uninitialized");
        super.performRender();
      }
    }
    graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { Block: Initial } } }, pointerRoot());
    graph.setEntities(input());
    const a = graph.blocks.getBlockState("a");
    if (!a) throw Error("no model");
    const off = a.$viewComponent.subscribe((view) => {
      if (view) a.setName("ready");
    });
    try {
      graph.start();
      graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
      frames(1);
      expect(a.getViewComponent()?.model.name).toBe("ready");
    } finally {
      off();
    }
  });

  it("releases both unowned ends if the first port observer throws", () => {
    const { c } = mount();
    c.updateConnection({ sourcePortId: "s", targetPortId: "t" });
    const source = c.$sourcePortState.peek(),
      target = c.$targetPortState.peek();
    source.updatePort({ x: 90, y: 90, lookup: false });
    target.updatePort({ x: 340, y: 130, lookup: false });
    frames(1);
    const stop = source.$state.subscribe((r) => {
      if (r.lookup) throw Error("released source");
    });
    try {
      expect(() => c.updateConnection({ sourcePortId: "s2", targetPortId: "t2" })).toThrow("released source");
    } finally {
      stop();
    }
    for (const end of [source, target]) {
      expect(end.observers.has(c)).toBe(false);
      expect(graph.rootStore.connectionsList.getPort(end.id)).toBeUndefined();
    }
  });
});
