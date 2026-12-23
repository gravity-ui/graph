import { batch } from "@preact/signals-core";

import type { Graph } from "../../../../graph";
import { Component } from "../../../../lib/scene/Component";
import type { ChildDescriptor } from "../../../../lib/scene/descriptors";
import type { TScenePrimitive } from "../../../../lib/scene/types";
import { selectedTag } from "../../../../services/tags/builtinTags";
import { Anchor } from "../../anchors";
import type { TAnchor, TAnchorClass } from "../../anchors";
import { BlockConnection } from "../../connections/BlockConnection";
import { Block } from "../Block";
import type { TBlock } from "../Block";

import { FAR, NEAR, anchored, frames, startAnchoredGraph } from "./utils/anchoredGraph";

class Mark extends Component {}
class ActivePort extends Anchor {}

class Card extends Block<TBlock, { compact?: boolean }> {
  public runs = { levels: 0, children: 0, classes: 0, positions: 0 };
  protected get expanded(): boolean {
    return false;
  }
  public compact(): void {
    this.setState({ compact: true });
  }
  protected override schematic(): TScenePrimitive[] {
    this.runs.levels++;
    return [{ kind: "rect", x: 0, y: 0, width: this.expanded ? 180 : 160, height: 50 }];
  }
  protected override updateChildren(): ChildDescriptor[] {
    this.runs.children++;
    const children = [...(super.updateChildren() ?? [])];
    if (this.expanded) children.push(Mark.create({}, { key: "mark", ref: "mark" }));
    return children;
  }
  protected override getAnchorClass(): TAnchorClass {
    this.runs.classes++;
    return this.expanded ? ActivePort : Anchor;
  }
  public override getAnchorPosition(a: TAnchor) {
    this.runs.positions++;
    const y = this.expanded ? 70 : 40;
    return { x: a.type === "OUT" ? this.model.width : 0, y: this.state.compact ? 19 : y };
  }
}
class Reactive extends Card {
  public static override readonly geometryTags = [selectedTag];
  protected override get expanded(): boolean {
    return Boolean(this.connectedState.isSelected());
  }
}
class Layout extends Block {
  public static override readonly geometryTags = [selectedTag];
  protected override updatePortPositions(): void {
    super.updatePortPositions();
    if (this.connectedState.isSelected()) this.requireAnchorPort("out").setPoint(this.model.x + 212, this.model.y + 43);
  }
}
class Route extends BlockConnection {
  public runs = 0;
  protected override updatePoints(...args: Parameters<BlockConnection["updatePoints"]>): void {
    this.runs++;
    super.updatePoints(...args);
  }
}

describe("block selection contracts", () => {
  let graph: Graph;
  const block = (id = "a") => graph.blocks.getBlockState(id)?.getViewComponent() as Block;
  const port = () => block().requireAnchorPort("out");
  const anchor = () => block().getAnchor("out");
  const edge = () => graph.connections.getConnectionState("c")?.getViewComponent() as Route;
  const tagged = () => graph.scene.tags.peekOf("block", "a").has(selectedTag);
  function mount(is: string, scale = NEAR, overlap = false) {
    const persisted = { ...anchored("a", 100, 100, is), selected: true };
    const b = anchored("b", overlap ? 140 : 500, 100, is);
    graph = startAnchoredGraph([persisted, b], scale, {
      blockComponents: { Card, Reactive, Layout },
      connection: Route,
    });
    if (!overlap) {
      graph.api.addConnection({
        id: "c",
        sourceBlockId: "a",
        sourceAnchorId: "out",
        targetBlockId: "b",
        targetAnchorId: "in",
      });
      frames();
    }
  }
  afterEach(() => graph.unmount());

  it.each(["Card", "Block"])(
    "raises %s and notifies the selection API without dispatching a component change",
    (is) => {
      mount(is, NEAR, true);
      const a = block();
      const prev = a.state;
      const change = jest.fn();
      const observed: unknown[] = [];
      const point = { x: 170, y: 124 };
      a.onChange(change);
      graph.on("blocks-selection-change", (ev) => {
        observed.push([a.connectedState.isSelected(), ev.changes.add, ev.changes.removed]);
      });
      expect(graph.getElementOverPoint(point)).toBe(block("b"));
      expect("selected" in prev).toBe(false);
      const cancel = graph.on("blocks-selection-change", (ev) => ev.preventDefault());
      graph.api.selectBlocks(["a"], true);
      frames();
      expect([a.connectedState.isSelected(), tagged()]).toEqual([false, false]);
      cancel();
      graph.api.selectBlocks(["a"], true);
      expect(a.connectedState.isSelected()).toBe(true);
      frames(1);
      expect(tagged()).toBe(true);
      expect(graph.getElementOverPoint(point)).toBe(a);
      graph.api.selectBlocks(["a"], false);
      frames();
      expect(tagged()).toBe(false);
      expect(a.state).toBe(prev);
      expect(observed).toEqual([
        [false, ["a"], []],
        [false, ["a"], []],
        [true, [], ["a"]],
      ]);
      expect(change).not.toHaveBeenCalled();
    }
  );

  it("does no component work for selection and still updates custom positions on local and model changes", () => {
    mount("Card");
    const a = block() as Card;
    const before = { ...a.runs };
    const routes = edge().runs;
    graph.api.selectBlocks(["a", "b"], true);
    frames();
    expect(a.runs).toEqual(before);
    expect(edge().runs).toBe(routes);
    a.compact();
    graph.api.updateBlock({ id: "a", width: 210 });
    frames(1);
    expect("selected" in a.state).toBe(false);
    expect(a.connectedState.isSelected()).toBe(true);
    expect(edge().connectionPoints?.[0]).toEqual({ x: 310, y: 119 });
    expect(graph.getElementOverPoint({ x: 310, y: 119 })).toBe(anchor());
  });

  it("applies both selected endpoints, classes, children, levels and hits before routing once", () => {
    mount("Reactive");
    const a = block();
    const oldPort = port();
    const oldAnchor = anchor();
    const before = edge().runs;
    graph.api.selectBlocks(["a", "b"], true);
    frames(1);
    expect(a.$.mark).toBeInstanceOf(Mark);
    expect(a.getSceneElementView()?.primitives).toContainEqual(expect.objectContaining({ width: 180 }));
    expect(oldAnchor?.isMounted()).toBe(false);
    expect(anchor()).toBeInstanceOf(ActivePort);
    expect(port()).toBe(oldPort);
    expect(port().owner).toBe(anchor());
    expect(graph.getElementOverPoint({ x: 300, y: 170 })).toBe(anchor());
    expect(edge().connectionPoints).toEqual([
      { x: 300, y: 170 },
      { x: 500, y: 170 },
    ]);
    expect(edge().runs).toBe(before + 1);
    graph.api.selectBlocks(["a", "b"], false);
    frames();
    expect(a.$.mark).toBeUndefined();
    expect(anchor()).not.toBeInstanceOf(ActivePort);
    expect(edge().connectionPoints?.[0]).toEqual({ x: 300, y: 140 });
  });

  it("updates the lazy port and routes before the first selected anchor appears", () => {
    mount("Reactive", FAR);
    const initial = port();
    graph.api.selectBlocks(["a"], true);
    graph.api.updateBlock({ id: "a", width: 240 });
    frames(1);
    expect(anchor()).toBeUndefined();
    expect(edge().connectionPoints?.[0]).toEqual({ x: 340, y: 170 });
    graph.cameraService.set({ scale: NEAR });
    frames(1);
    expect(anchor()).toBeInstanceOf(ActivePort);
    expect(port()).toBe(initial);
    expect(port().owner).toBe(anchor());
  });

  it("recognizes a layout implemented entirely in updatePortPositions", () => {
    mount("Layout");
    const previous = port().getPoint();
    graph.api.selectBlocks(["a"], true);
    frames(1);
    expect(edge().connectionPoints?.[0]).toEqual({ x: 312, y: 143 });
    expect(graph.getElementOverPoint({ x: 312, y: 143 })).toBe(anchor());
    graph.api.selectBlocks(["a"], false);
    frames(1);
    expect(edge().connectionPoints?.[0]).toEqual(previous);
  });

  it.each(["Card", "Reactive"])("rebinds %s with a pending selection and stale serialized data", (is) => {
    mount(is);
    const a = block();
    const old = a.connectedState;
    graph.api.selectBlocks(["a"], true);
    batch(() => {
      graph.blocks.deleteBlocks(["a"]);
      const next = { ...anchored("a", 270, 100, is), selected: true };
      graph.blocks.addBlock(next);
      graph.api.selectBlocks(["a"], false);
    });
    frames();
    const replacement = block();
    expect(replacement).not.toBe(a);
    expect(a.isMounted()).toBe(false);
    expect(old.getViewComponent()).toBeUndefined();
    expect(replacement.connectedState).not.toBe(old);
    expect(replacement.connectedState.isSelected()).toBe(false);
    expect("selected" in replacement.state).toBe(false);
    graph.api.selectBlocks(["a"], true);
    frames(1);
    expect(tagged()).toBe(true);
    expect("selected" in replacement.state).toBe(false);
    expect(replacement.connectedState.isSelected()).toBe(true);
    expect(port().getPoint()).toEqual({ x: 470, y: is === "Card" ? 140 : 170 });
    graph.setEntities({});
    frames();
    expect(graph.scene.store.size).toBe(0);
    expect(graph.connections.getAllPorts()).toHaveLength(0);
  });
});
