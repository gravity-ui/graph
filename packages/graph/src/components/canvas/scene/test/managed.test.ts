import { Graph } from "../../../../graph";
import type { ChildInputs } from "../../../../lib/scene/Component";
import { Component } from "../../../../lib/scene/Component";
import type { ChildDescriptor } from "../../../../lib/scene/descriptors";
import type { TScenePrimitive } from "../../../../lib/scene/types";
import { hoveredTag } from "../../../../services/tags/builtinTags";
import { hoverEvent, pointerRoot } from "../../../../test/pointer";
import { Anchor } from "../../anchors";
import type { TAnchor, TAnchorClass, TAnchorProps } from "../../anchors";
import { Block } from "../../blocks/Block";
import type { TBlock, TBlockProps } from "../../blocks/Block";
import { NEAR, anchored, frames } from "../../blocks/test/utils/anchoredGraph";
import { BlockConnection } from "../../connections/BlockConnection";

const mountedHook = Symbol("rule");
const clientHook = Symbol("client");

class Badge extends Component<{ width?: number }, { count?: number }> {
  public builds = 0;
  public bump(): void {
    this.setState({ count: 1 });
  }
  protected override onMount(): void {
    this.setState({ count: 0 });
    this.setProps({ width: 7 });
  }
  protected override schematic(): TScenePrimitive[] {
    this.builds++;
    return [{ kind: "rect", x: 0, y: 0, height: 5, width: this.props.width ?? 1 }];
  }
}

class Port extends Anchor {
  public builds = 0;
  protected override schematic() {
    this.builds++;
    return super.schematic();
  }
  protected override onMount(): void {
    this.setAffectsUsableRect(false);
    this.port.updatePort({ meta: { [mountedHook]: () => this } });
  }
  protected override updateChildren(): ChildDescriptor[] {
    return [Badge.create({}, { key: "badge", ref: "badge" })];
  }
}

type Data = TBlock<{ locked?: boolean; alternate?: boolean }> & { compact?: boolean };
type Props = TBlockProps & { offset?: number };
type Local = { compact?: boolean };
type Inputs = ChildInputs<Local, Props, Data>;
class Card extends Block<Data, Local, Props> {
  public checks: [Inputs, Inputs][] = [];
  public childrenRuns = 0;
  public builds = 0;
  public compact(compact: boolean): void {
    this.setState({ compact });
  }
  public resize(width: number): void {
    this.context.graph.api.updateBlock({ id: this.props.id, width });
  }
  public override getAnchorPosition(a: TAnchor) {
    return { x: a.type === "OUT" ? this.model.width + (this.props.offset ?? 0) : 0, y: this.state.compact ? 20 : 60 };
  }
  protected override onMount(): void {
    this.compact(true);
  }
  protected override getAnchorProps(): Partial<TAnchorProps> {
    return this.model.meta?.locked ? { disabled: true, size: 12 } : { size: 16 };
  }
  protected override getAnchorClass(): TAnchorClass {
    return this.model.meta?.alternate ? Anchor : Port;
  }
  protected override shouldUpdateChildren(prev: Inputs, next: Inputs): boolean {
    this.checks.push([prev, next]);
    return prev.model.meta?.locked !== next.model.meta?.locked || prev.state.compact !== next.state.compact;
  }
  protected override updateChildren(): ChildDescriptor[] {
    this.childrenRuns++;
    return [...(super.updateChildren() ?? [])];
  }
  protected override schematic(): TScenePrimitive[] {
    this.builds++;
    return [{ kind: "rect", x: 0, y: 0, width: this.model.width, height: 40 }];
  }
}

class Edge extends BlockConnection {
  public routes = 0;
  protected override updateChildren(): ChildDescriptor[] {
    return [];
  }
  public checks: [unknown, unknown][] = [];
  protected override shouldUpdateChildren(prev: { model: unknown }, next: { model: unknown }): boolean {
    this.checks.push([prev.model, next.model]);
    return false;
  }
  protected override updatePoints(...args: Parameters<BlockConnection["updatePoints"]>): void {
    this.routes++;
    super.updatePoints(...args);
  }
}

describe("managed component preparation", () => {
  let graph: Graph;
  const state = () => graph.blocks.getBlockState("a");
  const block = () => state()?.getViewComponent() as Card;
  const anchor = () => state()?.getViewComponent()?.getAnchor("out") as Port;
  const edge = () => graph.connections.getConnectionState("c")?.getViewComponent() as Edge;
  const a = { ...anchored("a", 100, 100, "card"), meta: { locked: true } };
  const b = anchored("b", 500, 100, "card");
  beforeEach(() => {
    graph = new Graph({ settings: { useBlocksAnchors: true } }, pointerRoot());
    graph.setEntities({
      blocks: [a, b],
      connections: [{ id: "c", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" }],
    });
    graph.updateSettings({ blockComponents: { card: Card }, connection: Edge });
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
    frames(1);
  });
  afterEach(() => graph.unmount());

  it("settles mount data and hooks before first publication without per-view trees", () => {
    const badge = anchor().$.badge as Badge;
    for (const view of [block(), anchor(), badge, edge()]) {
      expect(view).not.toHaveProperty("__comp");
      expect(view.runtime).toBe(graph.scene.runtime);
    }
    expect(anchor().getChildComponents()).toEqual([badge]);
    expect(block().getAnchor("out")).toBe(anchor());
    expect(anchor().hitBox.affectsUsableRect).toBe(false);
    expect(badge.getSceneElementView()?.primitives[0]).toMatchObject({ width: 7 });
    expect(edge().connectionPoints).toEqual([
      { x: 300, y: 120 },
      { x: 500, y: 120 },
    ]);
    frames();
    expect([block().builds, block().childrenRuns, badge.builds, edge().routes]).toEqual([1, 1, 1, 1]);
  });

  it("passes the applied and final connection models to its children predicate", () => {
    const model = graph.connections.getConnectionState("c");
    if (!model) throw new Error("Missing connection");
    const before = model.$state.peek();
    model.updateConnection({ label: "intermediate" });
    model.updateConnection({ label: "final" });
    frames(1);
    expect(edge().checks).toHaveLength(1);
    expect(edge().checks[0][0]).toBe(before);
    expect(edge().checks[0][1]).toBe(model.$state.peek());
  });

  it("prepares both owners before a single route, retaining the old snapshots", () => {
    const badge = anchor().$.badge as Badge;
    const before = state()?.$state.peek();
    badge.bump();
    block().compact(false);
    block().compact(true);
    graph.api.updateBlock({ id: "a", width: 240 });
    graph.api.updateBlock({ id: "a", width: 200, x: 150 });
    graph.api.updateBlock({ id: "b", x: 600 });
    frames(1);
    expect(block().checks).toHaveLength(1);
    const [prev, next] = block().checks[0];
    expect(prev.model).toBe(before);
    expect(next.model).toBe(state()?.$state.peek());
    expect(prev.state.compact && next.state.compact).toBe(true);
    expect([block().childrenRuns, block().builds, edge().routes, badge.state.count]).toEqual([1, 1, 2, 1]);
    expect(edge().connectionPoints).toEqual([
      { x: 350, y: 120 },
      { x: 600, y: 120 },
    ]);
    block().setProps({ offset: 13 });
    frames(1);
    expect(edge().connectionPoints?.[0].x).toBe(363);
    expect(anchor().getHitBox()[0]).toBe(355);
  });

  it("keeps the constructor defaults on equal descriptions and applies explicit input changes", () => {
    const pin = anchor();
    const update = (extra: Pick<TAnchorProps, "interactive" | "affectsUsableRect">) => {
      graph.api.updateBlock({ id: "a", anchors: a.anchors?.map((item) => ({ ...item, ...extra })) });
      frames(1);
      expect(anchor()).toBe(pin);
    };
    expect([pin.isInteractive(), pin.builds]).toEqual([true, 1]);
    update({});
    expect([pin.isInteractive(), pin.builds]).toEqual([true, 1]);
    update({ interactive: false });
    expect([pin.isInteractive(), pin.builds]).toEqual([false, 2]);
    update({});
    expect([pin.isInteractive(), pin.builds]).toEqual([true, 3]);
    update({ interactive: undefined });
    expect([pin.isInteractive(), pin.builds]).toEqual([true, 3]);
    update({ affectsUsableRect: true });
    expect(pin.hitBox.affectsUsableRect).toBe(true);
    update({});
    expect(pin.hitBox.affectsUsableRect).toBe(false);
    pin.setInteractive(false);
    frames(1);
    update({});
    expect(pin.isInteractive()).toBe(false);
    update({ interactive: true });
    expect(pin.isInteractive()).toBe(true);
    update({});
    expect(pin.isInteractive()).toBe(false);
  });

  it("applies a mount command after constructor inputs, then accepts later owner descriptions", () => {
    class Tool extends Component<{ interactive?: boolean; affectsUsableRect?: boolean }> {
      protected override onMount(): void {
        this.setInteractive(false);
        this.setAffectsUsableRect(false);
      }
    }
    class Owner extends Component<{ explicit: boolean }> {
      protected override updateChildren(): ChildDescriptor[] {
        return [Tool.create(this.props.explicit ? { interactive: true, affectsUsableRect: true } : {}, { key: "t" })];
      }
    }
    const owner = graph.scene.runtime.mount(Owner.create({ explicit: true }));
    frames(1);
    const tool = owner.getChild("t");
    if (!(tool instanceof Tool)) throw new Error("Missing tool");
    expect([tool.isInteractive(), tool.hitBox.affectsUsableRect]).toEqual([false, false]);
    owner.setProps({ explicit: true });
    frames(1);
    expect([tool.isInteractive(), tool.hitBox.affectsUsableRect]).toEqual([true, true]);
    owner.setProps({ explicit: false });
    frames(1);
    expect([tool.isInteractive(), tool.hitBox.affectsUsableRect]).toEqual([false, false]);
    graph.scene.runtime.unmount(owner);
  });

  it("drops omitted props, preserves Fit and releases a replaced class's own port hooks", () => {
    const port = anchor().port;
    const old = anchor();
    expect(old.props.disabled).toBe(true);
    graph.api.updateBlock({ id: "a", meta: { locked: false } });
    frames(1);
    expect(anchor()).toBe(old);
    expect(old.props.disabled).toBeUndefined();
    expect(old.hitBox.affectsUsableRect).toBe(false);
    expect(old.getHitBox()[2]).toBe(20);
    port.updatePort({ meta: { [clientHook]: 42 } });
    graph.api.updateBlock({ id: "a", meta: { locked: false, alternate: true } });
    frames(1);
    expect(anchor()).not.toBe(old);
    expect(port.owner).toBe(anchor());
    expect(port.meta).toEqual({ [clientHook]: 42 });
    const line = edge();
    const saved = graph.connections.getConnectionState("c");
    graph.setEntities({});
    frames();
    expect(saved?.getViewComponent()).toBeUndefined();
    expect(line.isMounted()).toBe(false);
    expect(graph.connections.getAllPorts()).toHaveLength(0);
    expect(graph.scene.store.size).toBe(0);
  });

  it("drops stale pending badge updates even on a same-class anchor rebind", () => {
    const old = anchor();
    const badge = old.$.badge as Badge;
    badge.bump();
    graph.api.updateBlock({ id: "a", anchors: [] });
    graph.api.updateBlock({ id: "a", anchors: a.anchors });
    frames();
    expect(anchor()).not.toBe(old);
    expect(old.isMounted()).toBe(false);
    expect(badge.isMounted()).toBe(false);
    expect(badge.builds).toBe(1);
    expect(anchor().$.badge).not.toBe(badge);
    expect((anchor().$.badge as Badge).state.count).toBe(0);
  });

  it("keeps the original hit extent while moving a raised anchor", () => {
    const view = anchor();
    view.dispatchEvent(hoverEvent("pointerenter", view));
    frames();
    expect(graph.scene.tags.peekOf("anchor", view.getEntityId()).has(hoveredTag)).toBe(true);
    graph.api.updateBlock({ id: "a", x: 105 });
    frames();
    expect(view.getHitBox()[2]).toBe(16);
    view.dispatchEvent(hoverEvent("pointerleave", view));
    frames();
    expect(view.getHitBox()[2]).toBe(16);
  });

  it("draws the latest width after restoring a previous model value", () => {
    block().resize(135);
    frames();
    expect(block().getSceneElementView()?.primitives).toContainEqual(expect.objectContaining({ width: 135 }));
    graph.api.updateBlock({ id: "a", x: 154, width: 200 });
    frames();
    expect(block().getSceneElementView()?.primitives).toContainEqual(expect.objectContaining({ width: 200 }));
  });

  it("unmounts a partly registered local child if its ref throws", () => {
    let bad: Badge | undefined;
    class Failing extends Card {
      protected override updateChildren(): ChildDescriptor[] {
        return [
          Badge.create(
            {},
            {
              ref: (instance) => {
                bad = instance;
                instance.bump();
                throw new Error("broken ref");
              },
            }
          ),
        ];
      }
    }
    graph.updateSettings({ blockComponents: { card: Failing } });
    expect(() => frames()).toThrow("broken ref");
    expect(bad?.hitBox.destroyed).toBe(true);
    expect(bad?.builds).toBe(0);
  });
  it("defers a second update from a user callback even when its target is in the current queue", () => {
    const badge = anchor().$.badge as Badge;
    const applied: number[] = [];
    badge.onChange(() => applied.push(badge.props.width ?? 0));
    const neighbor = graph.blocks.getBlockState("b")?.getViewComponent();
    neighbor?.onChange(() => badge.setProps({ width: 33 }));
    badge.setProps({ width: 22 });
    if (!(neighbor instanceof Card)) throw new Error("Missing neighbor");
    neighbor.compact(false);
    frames(1);
    expect(applied).toEqual([22]);
    frames(1);
    expect(applied).toEqual([22, 33]);
  });

  it("reads final inputs in layout before drawing, moves without rebuilding and invalidates explicitly", () => {
    class Note extends Component<{ x: number; width: number }> {
      public calls: string[] = [];
      protected override position() {
        return { x: this.props.x, y: 5 };
      }
      protected override layout() {
        this.calls.push("layout" + this.props.x);
      }
      protected override shouldRebuildDrawing(
        prev: ChildInputs<Note["state"], Note["props"]>,
        next: ChildInputs<Note["state"], Note["props"]>
      ) {
        return prev.props.width !== next.props.width;
      }
      protected override buildDrawing(): TScenePrimitive[] {
        this.calls.push("draw" + this.props.width);
        return [{ kind: "rect", x: 0, y: 0, width: this.props.width, height: 10 }];
      }
      public refresh() {
        this.invalidate();
      }
    }
    const note = graph.scene.runtime.mount(Note.create({ x: 20, width: 8 }));
    frames(1);
    expect(note.calls).toEqual(["layout20", "draw8"]);
    note.setProps({ x: 44 });
    frames(1);
    expect(note.readSceneOrigin()).toEqual({ x: 44, y: 5 });
    expect(note.calls).toEqual(["layout20", "draw8", "layout44"]);
    note.refresh();
    note.setProps({ x: 55 });
    frames(1);
    expect(note.calls.slice(-2)).toEqual(["layout55", "draw8"]);
    note.setProps({ width: 50 });
    frames(1);
    expect(note.getSceneElementView()?.primitives[0]).toMatchObject({ width: 50 });
  });

  it("keeps local keys independent of anchor ids even with a button before a port", () => {
    class MixedCard extends Card {
      protected override updateChildren(): ChildDescriptor[] {
        return [Badge.create({}, { key: "out", ref: "button" }), ...(super.updateChildren() ?? [])];
      }
    }
    graph.updateSettings({ blockComponents: { card: MixedCard } });
    frames(1);
    const card = block();
    const out = card.getAnchor("out");
    expect(out).toBeInstanceOf(Port);
    expect(card.$.button).toBeInstanceOf(Badge);
    expect(card.getChild("out") === card.$.button).toBe(true);
    graph.api.updateBlock({ id: "a", anchors: a.anchors?.slice().reverse() });
    frames(1);
    expect(card.getAnchor("out") === out).toBe(true);
    expect(card.getChild("out") === card.$.button).toBe(true);
  });

  it("updates custom hit geometry independently from the drawing", () => {
    class Handle extends Component<{ width: number }> {
      public static override hitLevels = ["schematic"] as const;
      protected override getHitRect() {
        return { x: 700, y: 200, width: this.props.width, height: 20 };
      }
      protected override shouldRebuildDrawing() {
        return false;
      }
      protected override buildDrawing() {
        return [];
      }
    }
    const handle = graph.scene.runtime.mount(Handle.create({ width: 20 }));
    frames(1);
    expect(handle.getHitBox()[2]).toBe(20);
    handle.setProps({ width: 90 });
    frames(1);
    expect(handle.getHitBox()[2]).toBe(90);
  });
  it("supports omitted props and reads position after layout in the first frame", () => {
    class Note extends Component {
      private left = 0;
      protected override layout() {
        this.left = 44;
      }
      protected override position() {
        return { x: this.left, y: 10 };
      }
    }
    const note = graph.scene.runtime.mount(Note.create());
    frames(1);
    expect(note.readSceneOrigin()).toEqual({ x: 44, y: 10 });
  });
});
