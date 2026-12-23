import { Component } from "../../../../lib/scene/Component";
import type { Drawing } from "../../../../lib/scene/Component";
import { isOnLevel } from "../../../../lib/scene/levels";
import { Anchor } from "../../anchors";
import type { TAnchor } from "../../anchors";
import { Block } from "../Block";

import { FAR, NEAR, anchored, frames, startAnchoredGraph } from "./utils/anchoredGraph";

class Pin extends Anchor<{ size: number }, { count: number }> {
  public override state = { count: 0 };
  public mounts = 0;
  public stops = 0;
  public seen: number[][] = [];
  protected override onMount() {
    this.mounts++;
    this.port.updatePort({ meta: { ready: true } });
  }
  protected override onUnmount() {
    this.stops++;
  }
  public increment() {
    this.setState((prev) => ({ count: prev.count + 1 }));
  }
  protected override detailed() {
    return super.schematic();
  }
  protected override schematic() {
    this.seen.push([this.state.count, this.props.size]);
    return super.schematic();
  }
}
class Card extends Block {
  protected override describeAnchor(a: TAnchor) {
    return Pin.create(
      { size: this.model.width > 200 ? 14 : 18 },
      { lod: a.type === "IN" && this.model.name !== "reveal" ? ["detailed"] : ["schematic", "detailed"] }
    );
  }
  protected override getAnchorPosition(a: TAnchor) {
    return { x: a.type === "OUT" ? this.model.width + 18 : -18, y: 70 };
  }
}

test("mount with port and live state before HitTest and first visibility", () => {
  const graph = startAnchoredGraph([anchored("a", 80), anchored("b", 9000)], FAR, { blockComponents: { Block: Card } });
  try {
    const owner = graph.getBlockComponent("a");
    const pin = owner?.getAnchor("out");
    const input = owner?.getAnchor("in");
    const other = graph.getBlockComponent("b")?.getAnchor("out");
    if (!(input instanceof Pin) || !(owner instanceof Card) || !(pin instanceof Pin) || !(other instanceof Pin))
      throw Error("missing instance");
    const port = owner.getAnchorPort("out");
    const index = () =>
      graph.hitTest.testBox({ minX: -1000, minY: -1000, maxX: 11000, maxY: 1000 }).filter((v) => v instanceof Anchor);
    const counts = () => [graph.scene.store.size, index().length, pin.mounts, pin.seen.length];
    expect(port?.owner).toBe(pin);
    expect(port?.meta).toEqual({ ready: true });
    expect(pin.isMounted()).toBe(true);
    expect(counts()).toEqual([2, 0, 1, 0]);
    expect(other.mounts).toBe(1);
    expect(input.mounts).toBe(1);
    expect(port?.getPoint()).toEqual({ x: 298, y: 170 });
    pin.increment();
    graph.api.updateBlock({ id: "a", x: 120, width: 230 });
    expect(pin.state.count).toBe(0);
    frames(1);
    expect(owner.getAnchor("out")).toBe(pin);
    expect(owner.getAnchorPort("out")).toBe(port);
    expect(port?.getPoint()).toEqual({ x: 368, y: 170 });
    expect(pin.state.count).toBe(1);
    expect(pin.props.size).toBe(14);
    expect(counts()).toEqual([2, 0, 1, 0]);
    expect(graph.getElementOverPoint({ x: 368, y: 170 })).not.toBe(pin);
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(counts()).toEqual([3, 1, 1, 1]);
    expect(pin.seen).toEqual([[1, 14]]);
    expect(graph.getElementOverPoint({ x: 368, y: 170 })).toBe(pin);
    expect(other.seen).toEqual([]);
    expect(input.seen).toEqual([]);
    expect(graph.getElementOverPoint({ x: 102, y: 170 })).not.toBe(input);
    graph.cameraService.set({ scale: 1 });
    frames(1);
    expect(counts()).toEqual([4, 2, 1, 1]);
    expect(input.mounts).toBe(1);
    expect(input.seen).toHaveLength(1);
    expect(graph.getElementOverPoint({ x: 102, y: 170 })).toBe(input);
    expect(input.getSceneElementView()?.primitives.every((p) => !isOnLevel(p.levelMask, "schematic"))).toBe(true);
    expect(other.seen).toEqual([]);
    graph.cameraService.set({ scale: FAR });
    frames(1);
    expect(graph.getElementOverPoint({ x: 368, y: 170 })).not.toBe(pin);
    expect(owner.getAnchor("out")).toBe(pin);
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(graph.getElementOverPoint({ x: 368, y: 170 })).toBe(pin);
    expect(counts()).toEqual([4, 2, 1, 1]);
    expect(graph.getElementOverPoint({ x: 102, y: 170 })).not.toBe(input);
    graph.setEntities({ blocks: [], connections: [] });
    frames(2);
    expect(pin.stops).toBe(1);
    expect(other.stops).toBe(1);
    expect(index()).toHaveLength(0);
    expect(graph.scene.store.size).toBe(0);
  } finally {
    graph.unmount();
  }
});

test("initially near, then LOD options change with the same props and camera", () => {
  const graph = startAnchoredGraph([anchored("a", 80)], NEAR, { blockComponents: { Block: Card } });
  try {
    const block = graph.getBlockComponent("a");
    const pin = block?.getAnchor("in");
    if (!(pin instanceof Pin)) throw Error("missing pin");
    const point = pin.port.getPoint();
    expect(graph.scene.store.size).toBe(2);
    expect(graph.getElementOverPoint(point)).not.toBe(pin);
    graph.api.updateBlock({ id: "a", name: "reveal" });
    frames(1);
    expect(graph.getElementOverPoint(point)).toBe(pin);
    expect(block?.getAnchor("in")).toBe(pin);
    graph.api.updateBlock({ id: "a", name: "hidden" });
    frames(1);
    expect(graph.getElementOverPoint(point)).not.toBe(pin);
    expect(block?.getAnchor("in")).toBe(pin);
    expect(pin.mounts).toBe(1);
    expect(pin.stops).toBe(0);
  } finally {
    graph.unmount();
  }
});

test("mixed creation policies, mandatory class and mask changes with a negative predicate", () => {
  class Next extends Pin {}
  class Mixed extends Block {
    protected override shouldUpdateChildren() {
      return false;
    }
    protected override describeAnchor(a: TAnchor) {
      if (a.id === "out") return Pin.create({ size: 18 });
      const lod = this.model.name === "always" ? undefined : ([] as const);
      return this.model.name === "replace" ? Next.create({ size: 18 }, { lod }) : Pin.create({ size: 18 }, { lod });
    }
  }
  const graph = startAnchoredGraph([anchored("a", 80)], FAR, { blockComponents: { Block: Mixed } });
  try {
    const block = graph.getBlockComponent("a");
    const pin = block?.getAnchor("in");
    if (!(pin instanceof Pin) || !(block instanceof Mixed)) throw Error("missing mixed block");
    expect(block.getAnchor("out")).toBeUndefined();
    const port = pin.port;
    pin.increment();
    graph.api.updateBlock({ id: "a", name: "replace" });
    frames(1);
    expect(pin.stops).toBe(1);
    expect(block.getAnchor("in")).toBeInstanceOf(Next);
    expect(block.getAnchor("in")?.port).toBe(port);
    expect(block.getAnchor("in")?.getSceneElementView()).toBeUndefined();
    graph.api.updateBlock({ id: "a", name: "again" });
    frames(1);
    const keep = block.getAnchor("in");
    graph.api.updateBlock({ id: "a", name: "always" });
    frames(1);
    expect(block.getAnchor("in")).toBe(keep);
    expect(keep?.getSceneElementView()).toBeDefined();
    expect(block.getAnchor("out")).toBeUndefined();
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(block.getAnchor("out")).toBeInstanceOf(Pin);
    expect(graph.getElementOverPoint(port.getPoint())).toBe(keep);
  } finally {
    graph.unmount();
  }
});

class Run extends Component<{ width: number }> {
  public builds = 0;
  protected override buildDrawing(): Drawing {
    this.builds++;
    return [{ kind: "rect", x: -200, y: 40, width: this.props.width, height: 24 }];
  }
  protected override hitBounds() {
    return { x: -200, y: 40, width: this.props.width, height: 24 };
  }
}

test("pan first reaches an ordinary child and a custom anchor's overhang outside their block", () => {
  class Distant extends Anchor {
    public static override LOOK_EXTENT = 100;
    protected override minimalistic(): Drawing {
      return [{ kind: "circle", cx: 0, cy: 0, r: 100, fill: "#0000ff" }];
    }
  }
  class Custom extends Block {
    protected override describeAnchor() {
      return Distant.create({}, { lod: ["minimalistic"] });
    }
    protected override getAnchorPosition() {
      return { x: -50, y: 80 };
    }
    protected override updateChildren() {
      return [Run.create({ width: this.model.width / 10 }, { lod: ["minimalistic"], key: "run" })];
    }
  }
  const graph = startAnchoredGraph([anchored("a", 11000)], FAR, { blockComponents: { Block: Custom } });
  try {
    const owner = graph.getBlockComponent("a");
    const button = owner?.getChild("run"),
      pin = owner?.getAnchor("out");
    if (!(button instanceof Run) || !(pin instanceof Distant)) throw Error("missing children");
    expect(button.builds).toBe(0);
    expect(pin.isPresented).toBe(false);
    graph.api.updateBlock({ id: "a", width: 400 });
    frames(1);
    graph.cameraService.set({ x: -82 });
    frames(1);
    expect(button.builds).toBe(1);
    expect(graph.getElementOverPoint({ x: 10830, y: 150 })).toBe(button);
    expect(pin.isPresented).toBe(false);
    graph.cameraService.set({ x: -86 });
    frames(1);
    expect(pin.isPresented).toBe(true);
    expect(pin.getSceneElementView()?.primitives[0].kind).toBe("circle");
    expect(button.builds).toBe(1);
    graph.cameraService.set({ x: -5300, scale: NEAR });
    frames(1);
    expect(graph.getElementOverPoint({ x: 10830, y: 150 })).not.toBe(button);
  } finally {
    graph.unmount();
  }
});

test("export at a different scale publishes a temporary drawing without creating input", () => {
  const graph = startAnchoredGraph([anchored("a", 80)], FAR, { blockComponents: { Block: Card } });
  try {
    const owner = graph.getBlockComponent("a"),
      pin = owner?.getAnchor("out");
    if (!(pin instanceof Pin)) throw Error("missing pin");
    const point = pin.port.getPoint();
    pin.increment();
    frames(1);
    const draw = () => {
      const canvas = graph.scene.toImage({
        rect: { x: 0, y: 0, width: 500, height: 300 },
        scale: NEAR,
        pixelRatio: 1,
        level: "schematic",
      });
      const context = canvas.getContext("2d") as unknown as { __getEvents(): { type: string }[] };
      return context.__getEvents().filter((e) => e.type === "arc").length;
    };
    const fail = jest.spyOn(CanvasRenderingContext2D.prototype, "setTransform").mockImplementation(() => {
      throw Error("export failed");
    });
    try {
      expect(draw).toThrow("export failed");
    } finally {
      fail.mockRestore();
    }
    expect(graph.scene.store.size).toBe(1);
    expect(pin.isPresented).toBe(false);
    expect(pin.getSceneElementView()).toBeUndefined();
    pin.seen.length = 0;
    expect(draw()).toBe(1);
    expect(pin.seen).toEqual([[1, 18]]);
    expect(graph.scene.store.size).toBe(1);
    expect(pin.isPresented).toBe(false);
    expect(pin.getSceneElementView()).toBeUndefined();
    expect(graph.hitTest.hasPendingUpdates()).toBe(false);
    expect(graph.getElementOverPoint(point)).not.toBe(pin);
    expect(draw()).toBe(1);
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(graph.getElementOverPoint(point)).toBe(pin);
    expect(pin.mounts).toBe(1);
    expect(draw()).toBe(1);
  } finally {
    graph.unmount();
  }
});

test.each([FAR, NEAR])("remove and re-add in one tick never transfers pending local state at %p", (scale) => {
  const graph = startAnchoredGraph([anchored("a", 80)], scale, { blockComponents: { Block: Card } });
  try {
    const owner = graph.getBlockComponent("a"),
      old = owner?.getAnchor("out");
    if (!(old instanceof Pin)) throw Error("missing original");
    old.increment();
    graph.api.updateBlock({ id: "a", anchors: [] });
    graph.api.updateBlock({ id: "a", anchors: anchored("a", 80).anchors });
    frames(1);
    const pin = owner?.getAnchor("out");
    if (!(pin instanceof Pin)) throw Error("missing replacement");
    expect(old.stops).toBe(1);
    expect(pin).not.toBe(old);
    expect(old.isMounted()).toBe(false);
    expect(pin.state.count).toBe(0);
    expect(pin.port.owner).toBe(pin);
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(graph.getElementOverPoint(pin.getPosition())).toBe(pin);
    graph.setEntities({ blocks: [], connections: [] });
    frames(1);
    expect(graph.scene.store.size).toBe(0);
    expect(pin.stops).toBe(1);
    expect(old.stops).toBe(1);
  } finally {
    graph.unmount();
  }
});

test("a hidden block can reveal a pending child with current layout, tags and colors", () => {
  const graph = startAnchoredGraph([anchored("a", 80)], FAR, { blockComponents: { Block: Card } });
  try {
    const card = graph.getBlockComponent("a"),
      pin = card?.getAnchor("out");
    if (!(card instanceof Card) || !(pin instanceof Pin)) throw Error("missing");
    card.setHiddenBlock(true);
    frames(1);
    graph.api.updateBlock({ id: "a", width: 240 });
    pin.toggleSelected();
    graph.setColors({ anchor: { background: "#00ffee" } });
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(pin.seen).toHaveLength(0);
    expect(pin.getSceneElementView()).toBeUndefined();
    card.setHiddenBlock(false);
    frames(1);
    expect(pin.seen).toEqual([[0, 14]]);
    expect(graph.getElementOverPoint({ x: 338, y: 170 })).toBe(pin);
    const element = pin.getSceneElementView();
    if (!element) throw Error("missing live drawing");
    const style = graph.scene.store.getStyles()[element.styleId];
    expect(style.base?.anchor?.color).toBe("#00ffee");
    expect(style.parts?.border?.visible).toBe(true);
  } finally {
    graph.unmount();
  }
});
