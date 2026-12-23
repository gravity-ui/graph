import { Anchor } from "../../../components/canvas/anchors";
import type { TAnchor } from "../../../components/canvas/anchors";
import { Block } from "../../../components/canvas/blocks/Block";
import {
  FAR,
  NEAR,
  anchored,
  frames,
  startAnchoredGraph,
} from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { Graph } from "../../../graph";
import { Component } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { prepare } from "../../../lib/scene/lifecycle";
import { pointerRoot } from "../../../test/pointer";

class Dot extends Anchor<{ compact: boolean; size: number }, { count: number }> {
  public override state = { count: 0 };
  public seen: string[] = [];
  public override activate() {
    this.setState((s) => ({ count: s.count + 1 }));
    super.activate();
  }
  protected override schematic() {
    this.seen.push(this.colors.anchor.background);
    return super.schematic();
  }
}
class Alternate extends Dot {}
class Label extends Component<{ label: string }> {}
class Card extends Block<ReturnType<typeof anchored>, { compact: boolean; other?: boolean }> {
  public override state = { compact: false, other: false };
  public seen: number[] = [];
  public requests = 0;
  public ordinary = 0;
  public change(compact: boolean, other = false) {
    this.setState({ compact, other });
  }
  protected override describeAnchor(a: TAnchor) {
    this.requests++;
    const props = { compact: this.state.compact, size: this.state.compact ? 14 : 18 };
    return this.state.other && a.id === "out" ? Alternate.create(props) : Dot.create(props);
  }
  protected override getAnchorPosition(a: TAnchor) {
    return { x: a.type === "OUT" ? this.model.width + 18 : -18, y: this.constants.block.HEAD_HEIGHT + 12 };
  }
  protected override updateChildren() {
    this.ordinary++;
    return this.state.compact ? [] : [Label.create({ label: "run" }, { key: "out" })];
  }
  protected override didMount() {
    this.seen.push(this.getAnchor("out")?.props.size ?? -1);
  }
  protected override didUpdate() {
    this.seen.push(this.getAnchor("out")?.props.size ?? -1);
  }
}
test.each([true, false])("same pass for child and owner, child first %s", (childFirst) => {
  const graph = startAnchoredGraph([anchored("a", 80)], NEAR, { blockComponents: { Block: Card } });
  try {
    const owner = graph.getBlockComponent("a");
    if (!(owner instanceof Card)) throw Error("missing block");
    const pin = owner.getAnchor("out");
    if (!(pin instanceof Dot)) throw Error("missing anchor");
    const spy = jest.spyOn(pin, prepare);
    const old = owner.getChild("out");
    expect(old).toBeInstanceOf(Label);
    expect(owner.requests).toBe(2);
    if (!childFirst) owner.change(true);
    pin.activate();
    pin.activate();
    if (childFirst) owner.change(true);
    expect(pin.state.count).toBe(0);
    frames(1);
    expect(pin.state.count).toBe(2);
    expect(pin.props.size).toBe(14);
    expect(owner.seen).toEqual([18, 14]);
    expect(owner.getChild("out")).toBeUndefined();
    expect(owner.requests).toBe(4);
    frames(3);
    expect(spy).toHaveBeenCalledTimes(1);
    pin.activate();
    frames(1);
    expect(owner.seen).toEqual([18, 14]);
    const keep = owner.getAnchor("in");
    owner.change(false, true);
    frames(1);
    expect(owner.getChild("out")).not.toBe(old);
    expect(owner.getAnchor("in")).toBe(keep);
    expect(owner.getAnchor("out")).toBeInstanceOf(Alternate);
    expect(owner.getAnchor("out")?.port).toBe(pin.port);
    expect(pin.isMounted()).toBe(false);
    expect(pin.port.owner).not.toBe(pin);
  } finally {
    graph.unmount();
  }
});
test("isolates colors and layout by graph and keeps identity through a theme update", () => {
  const make = () => startAnchoredGraph([anchored("a", 80)], NEAR, { blockComponents: { Block: Card } });
  const first = make(),
    second = make();
  try {
    const pin = first.getBlockComponent("a")?.getAnchor("out"),
      other = second.getBlockComponent("a")?.getAnchor("out");
    if (!(pin instanceof Dot) || !(other instanceof Dot)) throw Error("missing roots");
    const prior = other.seen.slice();
    first.setColors({ anchor: { background: "#00ffee" } });
    frames(1);
    expect(first.getBlockComponent("a")?.getAnchor("out")).toBe(pin);
    expect(pin.seen.at(-1)).toBe("#00ffee");
    expect(other.seen).toEqual(prior);
    expect(pin).toBeInstanceOf(GraphComponent);
    expect(pin).toBeInstanceOf(Component);
  } finally {
    first.unmount();
    second.unmount();
  }
});
test.each([Block, Card])("a preexisting connection follows HEAD_HEIGHT in the same frame (%p)", (Kind) => {
  const graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { Block: Kind } } }, pointerRoot());
  const link = { id: "line", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" };
  try {
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
    graph.setEntities({ blocks: [], connections: [link] });
    frames(1);
    graph.setEntities({ blocks: [anchored("a", 80), anchored("b", 400)], connections: [link] });
    frames(1);
    const pin = graph.getBlockComponent("a")?.getAnchor("out");
    const line = graph.connections.getConnectionState("line")?.getViewComponent();
    const x = Kind === Block ? 280 : 298,
      y = Kind === Block ? 188 : 176;
    expect(pin?.port.getPoint()).toEqual({ x, y });
    graph.setConstants({ block: { HEAD_HEIGHT: 32 } });
    frames(1);
    expect(pin?.port.getPoint()).toEqual({ x, y: y - 32 });
    expect(pin?.getSceneElementView()).toMatchObject({ x, y: y - 32 });
    expect(graph.getElementOverPoint({ x, y: y - 32 })).toBe(pin);
    expect(line?.connectionPoints?.[0]).toEqual({ x, y: y - 32 });
  } finally {
    graph.unmount();
  }
});
test("the first visible model children survive a false predicate and an empty local list", () => {
  class Lazy extends Card {
    protected override shouldUpdateChildren() {
      return false;
    }
    protected override updateChildren() {
      return [];
    }
  }
  const graph = startAnchoredGraph([anchored("a", 80)], FAR, { blockComponents: { Block: Lazy } });
  try {
    const block = graph.getBlockComponent("a");
    if (!(block instanceof Lazy)) throw Error("missing block");
    expect(block.requests).toBe(2);
    expect(block.getAnchor("out")).toBeUndefined();
    const port = block.getAnchorPort("out");
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(block.getAnchor("out")?.port).toBe(port);
    expect(block.requests).toBe(2);
    graph.api.updateBlock({ id: "a", anchors: [{ id: "in", type: "IN", blockId: "a" }] });
    frames(1);
    expect(block.getAnchor("out")).toBeUndefined();
    expect(block.getAnchor("in")).toBeInstanceOf(Dot);
  } finally {
    graph.unmount();
  }
});
test("a retired block cannot reclaim a port and a missing id creates no port", () => {
  const graph = startAnchoredGraph([anchored("a", 80)], NEAR);
  try {
    const owner = graph.getBlockComponent("a");
    if (!owner) throw Error("missing block");
    const count = owner.getPorts().length;
    expect(owner.getAnchorPort("missing")).toBeUndefined();
    expect(owner.getPorts()).toHaveLength(count);
    graph.setEntities({ blocks: [], connections: [] });
    graph.setEntities({ blocks: [anchored("a", 280)], connections: [] });
    frames(1);
    const live = graph.getBlockComponent("a");
    const current = live?.getAnchor("out");
    if (!current) throw Error("new anchor");
    expect(owner).not.toBe(live);
    expect(owner.getAnchorPort("out")).toBeUndefined();
    expect(() => owner.getPort(current.port.id)).toThrow("unmount");
    expect(current.port.owner).toBe(current);
    expect(graph.getElementOverPoint(current.port.getPoint())).toBe(current);
    graph.api.updateBlock({ id: "a", anchors: [] });
    expect(live?.getAnchorPort("out")).toBeUndefined();
    frames(1);
    expect(live?.getAnchorPort("out")).toBeUndefined();
  } finally {
    graph.unmount();
  }
});
test("self-removal during onMount releases the hook's snapping metadata", () => {
  class Self extends Anchor {
    protected override onMount() {
      this.port.updatePort({ meta: { snapCondition: () => false } });
      this.runtime.unmount(this);
    }
  }
  class SelfCard extends Block {
    protected override describeAnchor() {
      return Self.create({});
    }
  }
  const graph = startAnchoredGraph([anchored("a", 80)], NEAR, { blockComponents: { Block: SelfCard } });
  try {
    const owner = graph.getBlockComponent("a");
    const port = owner?.getAnchorPort("out");
    if (!port) throw Error("port");
    expect(port.owner).toBe(owner);
    expect(port.meta).toBeUndefined();
    expect(owner?.getChildComponents()).toEqual([]);
  } finally {
    graph.unmount();
  }
});
test("explicit world-position dependency refreshes the typed input on translation", () => {
  class World extends Block {
    protected override describeAnchor() {
      return Dot.create({ compact: this.model.x > 200, size: 16 });
    }
    protected override shouldUpdateChildren() {
      return true;
    }
  }
  const graph = startAnchoredGraph([anchored("a", 80)], NEAR, { blockComponents: { Block: World } });
  try {
    const pin = graph.getBlockComponent("a")?.getAnchor("out");
    expect(pin?.props.compact).toBe(false);
    graph.api.updateBlock({ id: "a", x: 280 });
    frames(1);
    expect(graph.getBlockComponent("a")?.getAnchor("out")).toBe(pin);
    expect(pin?.props.compact).toBe(true);
  } finally {
    graph.unmount();
  }
});
test.each([true, false])("retains port edits between an interrupted mount and retry=%s", (retry) => {
  let first = true;
  class Retry extends Anchor {
    protected override onMount() {
      this.port.updatePort({ meta: { snapCondition: () => false } });
      if (first) {
        first = false;
        throw Error("retry");
      }
    }
  }
  class RetryCard extends Block {
    protected override describeAnchor() {
      return Retry.create({});
    }
  }
  const graph = startAnchoredGraph([anchored("a", 80)], FAR, { blockComponents: { Block: RetryCard } });
  try {
    const owner = graph.getBlockComponent("a");
    if (!owner) throw Error("missing block");
    const port = owner.requireAnchorPort("in");
    graph.cameraService.set({ scale: NEAR });
    expect(() => frames(1)).toThrow("retry");
    const pending = port.owner;
    if (!(pending instanceof Retry)) throw Error("missing pending anchor");
    expect(port.meta).toBeUndefined();
    port.updatePort({ meta: { client: 42 } });
    if (retry) graph.scene.runtime.flush();
    graph.scene.runtime.unmount(pending);
    expect(port.meta).toEqual({ client: 42 });
  } finally {
    graph.unmount();
  }
});
