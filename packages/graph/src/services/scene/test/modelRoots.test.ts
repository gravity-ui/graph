import { Anchor } from "../../../components/canvas/anchors";
import { Block } from "../../../components/canvas/blocks/Block";
import { NEAR, anchored, frames } from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { BlockConnection } from "../../../components/canvas/connections/BlockConnection";
import { Graph } from "../../../graph";
import { pointerRoot } from "../../../test/pointer";
import { Layer } from "../../Layer";
import { entityKey } from "../../tags/TagStore";

test("the model owns scene roots directly, even when data precede settings", () => {
  class Card extends Block {}
  class Line extends BlockConnection {}
  const graph = new Graph({}, pointerRoot());
  graph.setEntities({
    blocks: [anchored("a", 80), anchored("b", 400)],
    connections: [{ id: "c", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" }],
  });
  graph.updateSettings({ useBlocksAnchors: true, blockComponents: { Block: Card }, connection: Line });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(1);
    const model = graph.blocks.getBlockState("a");
    const block = model?.getViewComponent();
    const line = graph.connections.getConnectionState("c")?.getViewComponent();
    expect(block).toBeInstanceOf(Card);
    expect(line).toBeInstanceOf(Line);
    for (const root of [block, line]) {
      expect(root?.getParent()).toBeUndefined();
      expect(root?.runtime).toBe(graph.scene.runtime);
    }
    const anchor = block?.getAnchor("out");
    expect(anchor).toBeInstanceOf(Anchor);
    expect(anchor?.getParent()).toBe(block);
    expect(model).not.toHaveProperty("peekAnchorState");
    expect(block?.requireAnchorPort("out").owner).toBe(anchor);
    expect(line?.connectionPoints?.[0]).toEqual(anchor?.getPosition());
  } finally {
    graph.unmount();
  }
});

it("does not mount an obsolete anchor after another layer replaces the scene", () => {
  const graph = new Graph({ settings: { useBlocksAnchors: true } }, pointerRoot());
  let change = true;
  class Replacing extends Layer {
    protected override render() {
      if (change) {
        change = false;
        graph.setEntities({ blocks: [] });
      }
    }
  }
  graph.addLayer(Replacing, {});
  graph.setEntities({ blocks: [anchored("a", 80)] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(2);
    expect(graph.blocks.getBlockState("a")).toBeUndefined();
    expect(graph.scene.store.size).toBe(0);
  } finally {
    graph.unmount();
  }
});

it.each(["a", "b"])("applies anchor removals atomically when an onChange observer writes into model %s", (id) => {
  const graph = new Graph({ settings: { useBlocksAnchors: true } }, pointerRoot());
  graph.setEntities({ blocks: [anchored("a", 80), anchored("b", 400)] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(1);
    const other = graph.blocks.getBlockState(id);
    const old = other?.getViewComponent()?.getAnchor("out");
    expect(old).toBeDefined();
    expect(other).not.toHaveProperty("peekAnchorState");
    const off = graph.blocks
      .getBlockState("a")
      ?.getViewComponent()
      ?.onChange(() => {
        off?.();
        graph.api.updateBlock({ id, anchors: [] });
      });
    graph.api.updateBlock({ id: "a", x: 200 });
    frames(2);
    expect(old?.model.id).toBe("out");
    expect(old?.isEntityAvailable()).toBe(false);
    expect(old?.hitBox.destroyed).toBe(true);
    expect(other?.getViewComponent()?.getAnchor("out")).toBeUndefined();
  } finally {
    graph.unmount();
  }
});

it.each(["block", "anchors"])("removes all ports when an unmount listener throws while removing %s", (source) => {
  const graph = new Graph({ settings: { useBlocksAnchors: true } }, pointerRoot());
  graph.setEntities({ blocks: [anchored("a", 80)] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(1);
    const card = graph.blocks.getBlockState("a")?.getViewComponent();
    if (!card) throw new Error("Missing card");
    const left = card.getAnchor("in");
    const right = card.getAnchor("out");
    left?.onUnmounted(() => {
      throw new Error("cleanup");
    });
    expect(() => {
      if (source === "block") graph.scene.runtime.unmount(card);
      else {
        graph.api.updateBlock({ id: "a", anchors: [] });
        graph.scene.runtime.flush();
      }
    }).toThrow("cleanup");
    expect(left?.hitBox.destroyed).toBe(true);
    expect(right?.hitBox.destroyed).toBe(true);
    expect(graph.scene.store.size).toBe(source === "block" ? 0 : 1);
  } finally {
    graph.unmount();
  }
});

it("hands off one ID between different scene classes on the first frame", () => {
  class Alternative extends Block {}
  const graph = new Graph(
    { settings: { useBlocksAnchors: true, blockComponents: { Block: Alternative } } },
    pointerRoot()
  );
  graph.setEntities({ blocks: [anchored("a", 80)] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(1);
    const model = graph.blocks.getBlockState("a");
    expect(model?.getViewComponent()).toBeInstanceOf(Alternative);
    for (const type of [Block, Alternative, Block]) {
      const old = model?.getViewComponent();
      graph.updateSettings({ blockComponents: { Block: type } });
      frames(1);
      const next = model?.getViewComponent();
      expect(old?.hitBox.destroyed).toBe(true);
      expect(next).toBeInstanceOf(type);
      expect(graph.scene.store.get(entityKey("block", "a"))).toBeDefined();
      expect(graph.getElementOverPoint({ x: 150, y: 145 })).toBe(next);
      expect(next?.getAnchor("out")?.isEntityAvailable()).toBe(true);
      expect(next?.requireAnchorPort("out").owner).toBe(next?.getAnchor("out"));
    }
  } finally {
    graph.unmount();
  }
});

it.each([3, 12, 13, 1000])("resolves %i mounted anchors without adapters across reorder and removal", (length) => {
  const graph = new Graph({ settings: { useBlocksAnchors: true } }, pointerRoot());
  const inputs = Array.from({ length }, (_, index) => ({ id: "port-" + index, type: "OUT", blockId: "a", index }));
  graph.setEntities({ blocks: [{ ...anchored("a", 80), height: 100 + length * 25, anchors: inputs }] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    frames(1);
    const model = graph.blocks.getBlockState("a");
    const owner = model?.getViewComponent();
    if (!owner || !model) throw new Error("Missing mounted block");
    const initial = inputs.map(({ id }) => owner.getAnchor(id));
    expect(initial.every((a) => a instanceof Anchor && a.port.owner === a)).toBe(true);
    expect(owner.getAnchor("missing")).toBeUndefined();
    graph.api.updateBlock({ id: "a", anchors: [...inputs].reverse() });
    frames(1);
    expect(inputs.every(({ id }, index) => owner.getAnchor(id) === initial[index])).toBe(true);
    expect(model).not.toHaveProperty("peekAnchorState");
    const last = inputs[length - 1].id;
    const port = owner.requireAnchorPort(last);
    port.setOwner(owner);
    expect(owner.getAnchor(last)).toBeUndefined();
    const child = initial[length - 1];
    if (!child) throw new Error("Missing child");
    port.setOwner(child);
    expect(owner.getAnchor(last)).toBe(child);
    graph.api.updateBlock({ id: "a", anchors: inputs.slice(1) });
    expect(owner.getAnchor("port-0")).toBeUndefined();
    frames(1);
    expect(initial[0]?.hitBox.destroyed).toBe(true);
    expect(owner.getAnchor(last)).toBe(child);
    graph.setEntities({ blocks: [] });
    expect(owner.getAnchor(last)).toBeUndefined();
  } finally {
    graph.unmount();
  }
});
