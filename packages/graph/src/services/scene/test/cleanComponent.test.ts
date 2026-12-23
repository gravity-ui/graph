import { Anchor } from "../../../components/canvas/anchors";
import type { TAnchor, TAnchorProps } from "../../../components/canvas/anchors";
import { Block } from "../../../components/canvas/blocks/Block";
import { NEAR, anchored, frames } from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { BlockConnection } from "../../../components/canvas/connections";
import { Graph } from "../../../graph";
import { Component } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { pointer, pointerRoot } from "../../../test/pointer";
import { selectedTag } from "../../tags/builtinTags";

class Pin extends Anchor<TAnchorProps, { count: number }> {
  public override state = { count: 0 };
  public prepares = 0;
  public drawings = 0;
  public removed = false;
  public bump() {
    this.setState(({ count }) => ({ count: count + 1 }));
  }
  protected override onMount() {
    this.bump();
    this.bump();
  }
  protected override onPrepared() {
    this.prepares++;
  }
  protected override onUnmount() {
    this.removed = true;
  }
  protected override schematic() {
    this.drawings++;
    return super.schematic();
  }
}
class Operation extends Block {
  public childrenBuilt = 0;
  public drawings = 0;
  public compact() {
    this.setState({ compact: true });
  }
  protected override getAnchorClass() {
    return Pin;
  }
  protected override getAnchorProps() {
    return { size: this.state.compact ? 14 : 18 };
  }
  protected override schematic() {
    this.drawings++;
    return super.schematic();
  }
  protected override updateChildren() {
    this.childrenBuilt++;
    return [...(super.updateChildren() ?? [])];
  }
}
function editor(kind: typeof Operation = Operation) {
  const graph = new Graph({}, pointerRoot());
  graph.setEntities({
    blocks: [anchored("a", 80), anchored("b", 400)],
    connections: [{ id: "c", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" }],
  });
  graph.updateSettings({ useBlocksAnchors: true, blockComponents: { Block: kind } });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  frames(1);
  const block = graph.blocks.getBlockState("a")?.getViewComponent();
  if (!(block instanceof Operation)) throw Error("missing block");
  const pin = block.getAnchor("out");
  if (!(pin instanceof Pin)) throw Error("missing anchor");
  const line = graph.connections.getConnectionState("c")?.getViewComponent();
  if (!(line instanceof BlockConnection)) throw Error("missing connection");
  return { graph, block, pin, line };
}
test("a hook without super cannot suppress publish, hit testing, or release", () => {
  const { graph, block, pin, line } = editor();
  try {
    expect(Object.getPrototypeOf(GraphComponent.prototype)).toBe(Component.prototype);
    expect(Object.getPrototypeOf(Block.prototype)).toBe(GraphComponent.prototype);
    expect(Object.getPrototypeOf(Anchor.prototype)).toBe(GraphComponent.prototype);
    expect(Object.getPrototypeOf(Object.getPrototypeOf(BlockConnection.prototype))).toBe(GraphComponent.prototype);
    expect(pin.state).toEqual({ count: 2 });
    expect(block.state).toEqual({});
    expect(pin.getSceneElementView()?.primitives.length).toBeGreaterThan(0);
    expect(pin.getPosition()).toEqual({ x: 280, y: 188 });
    expect(graph.getElementOverPoint(pin.getPosition())).toBe(pin);
    expect(line.connectionPoints?.[0]).toEqual(pin.getPosition());
    const before = [pin.drawings, block.drawings, block.childrenBuilt];
    graph.api.updateBlock({ id: "a", x: 137 });
    frames(1);
    expect(pin.getPosition()).toEqual({ x: 337, y: 188 });
    expect(graph.getElementOverPoint(pin.getPosition())).toBe(pin);
    expect(line.connectionPoints?.[0]).toEqual(pin.getPosition());
    expect([pin.drawings, block.drawings, block.childrenBuilt]).toEqual(before);
    const prepared = pin.prepares;
    pin.bump();
    block.compact();
    expect(pin.props.size).toBe(18);
    frames(1);
    expect(pin.props.size).toBe(14);
    expect(pin.state).toEqual({ count: 3 });
    expect(pin.prepares).toBe(prepared + 1);
    const model = block.connectedState;
    const list = model.$anchors.peek();
    pin.bump();
    graph.api.updateBlock({ id: "a", anchors: [] });
    expect(block.getAnchor("out")).toBeUndefined();
    graph.api.updateBlock({ id: "a", anchors: list });
    frames(1);
    expect(pin.removed).toBe(true);
    expect(pin.getSceneElementView()).toBeUndefined();
    expect(pin.hitBox.destroyed).toBe(true);
    expect(pin.state.count).toBe(3);
    const next = block.getAnchor("out");
    expect(next).not.toBe(pin);
    expect(next?.state).toEqual({ count: 2 });
    expect(graph.getElementOverPoint(pin.getPosition())).toBe(next);
  } finally {
    graph.unmount();
  }
});
test("selection-dependent geometry uses the tag subscription", () => {
  class Adjusted extends Operation {
    static override geometryTags = [selectedTag];
    public override getAnchorPosition(a: TAnchor) {
      const p = super.getAnchorPosition(a);
      return { ...p, x: p.x + (this.connectedState.isSelected() ? 12 : 0) };
    }
  }
  const { graph, block, pin, line } = editor(Adjusted);
  try {
    block.connectedState.setSelection(true);
    frames(1);
    expect(pin.getPosition().x).toBe(292);
    expect(line.connectionPoints?.[0]).toEqual(pin.getPosition());
    expect(block.state).toEqual({});
    block.connectedState.setSelection(false);
    frames(1);
    expect(pin.getPosition().x).toBe(280);
  } finally {
    graph.unmount();
  }
});

test("mounted descendants see theme changes and listen only on the current root", () => {
  const keys = jest.fn();
  class ListeningPin extends Pin {
    protected override onMount() {
      if (this.model.id === "out") this.onRootEvent("keyup", () => keys());
    }
  }
  class ListeningBlock extends Operation {
    protected override getAnchorClass() {
      return ListeningPin;
    }
  }
  const { graph, block, pin } = editor(ListeningBlock);
  try {
    const note = graph.scene.runtime.mount(GraphComponent.create({}));
    const first = pin.context.root;
    if (!first) throw Error("missing first root");
    first.dispatchEvent(new KeyboardEvent("keyup"));
    const colors = pin.context.colors;
    const draws = pin.drawings;
    graph.api.updateGraphColors({ connection: { background: "#00affa" } });
    frames(1);
    expect(note.context.colors).toBe(pin.context.colors);
    expect(pin.context.colors).not.toBe(colors);
    expect(pin.context.colors.connection.background).toBe("#00affa");
    expect(pin.drawings).toBe(draws + 1);
    graph.detach();
    first.dispatchEvent(new KeyboardEvent("keyup"));
    expect(keys).toHaveBeenCalledTimes(2);
    const next = pointerRoot();
    graph.attach(next);
    graph.start();
    frames(2);
    expect(block.getAnchor("out")).toBe(pin);
    expect(pin.context.root).toBe(next);
    expect(note.context.root).toBe(next);
    first.dispatchEvent(new KeyboardEvent("keyup"));
    expect(keys).toHaveBeenCalledTimes(2);
    next.dispatchEvent(new KeyboardEvent("keyup"));
    expect(keys).toHaveBeenCalledTimes(4);
    graph.setEntities({});
    frames(1);
    next.dispatchEvent(new KeyboardEvent("keyup"));
    expect(keys).toHaveBeenCalledTimes(4);
  } finally {
    graph.unmount();
  }
});

test("a removed port stops accepting input before the next scene flush", () => {
  const { graph, pin } = editor();
  try {
    const { x, y } = pin.getPosition();
    const press = jest.fn();
    pin.on("press", press);
    graph.api.updateBlock({ id: "a", anchors: [] });
    expect(graph.getElementOverPoint({ x, y })).not.toBe(pin);
    pointer(graph, "pointerdown", { clientX: x, clientY: y, pointerType: "touch" });
    expect(press).not.toHaveBeenCalled();
  } finally {
    graph.unmount();
  }
});

test("a failing cleanup is reported after all scene and model roots are disposed", () => {
  class Bad extends Operation {
    protected override onUnmount() {
      if (this.props.id === "a") throw Error("block cleanup");
    }
  }
  class Note extends Component {
    protected override onUnmount() {
      throw Error("note cleanup");
    }
  }
  const { graph, block, pin, line } = editor(Bad);
  const other = graph.blocks.getBlockState("b")?.getViewComponent();
  const note = graph.scene.runtime.mount(Note.create());
  frames(1);
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(() => graph.unmount()).toThrow("note cleanup");
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: "block cleanup" }));
    for (const view of [block, other, line, note, pin]) expect(view?.isMounted()).toBe(false);
    expect(pin.hitBox.destroyed).toBe(true);
    expect(graph.scene.store.size).toBe(0);
    expect(graph.blocks.getBlockState("b")).toBeUndefined();
    expect(graph.connections.getAllPorts()).toHaveLength(0);
  } finally {
    log.mockRestore();
  }
});

test("Fit follows its owner even when reconciliation is skipped", () => {
  class Tip extends Component {
    protected override hitBounds() {
      return { x: 400, y: 0, width: 20, height: 30 };
    }
  }
  class Owner extends Component {
    public fit(value: boolean) {
      this.setAffectsUsableRect(value);
    }
    protected override shouldUpdateChildren() {
      return false;
    }
    protected override updateChildren() {
      return [Tip.create({}, { key: "tip" })];
    }
  }
  const graph = new Graph({}, pointerRoot());
  graph.start();
  try {
    const owner = graph.scene.runtime.mount(Owner.create({}));
    frames(1);
    const child = owner.getChild("tip");
    expect(child?.hitBox.affectsUsableRect).toBe(true);
    owner.fit(false);
    frames(1);
    expect(child?.hitBox.affectsUsableRect).toBe(false);
    owner.setProps({ affectsUsableRect: true });
    frames(1);
    expect(owner.getChild("tip")).toBe(child);
    expect(child?.hitBox.affectsUsableRect).toBe(true);
  } finally {
    graph.unmount();
  }
});

test("a failed anchor mount does not publish an abandoned snapping handler", () => {
  const snap = jest.fn();
  class Failed extends Anchor {
    protected override onMount() {
      if (this.model.id !== "out") return;
      this.port.updatePort({ meta: { snapCondition: snap } });
      throw Error("failed pin");
    }
  }
  class Card extends Block {
    protected override getAnchorClass() {
      return Failed;
    }
  }
  const graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { Block: Card } } }, pointerRoot());
  graph.setEntities({ blocks: [anchored("a", 80)] });
  graph.start();
  graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
  try {
    expect(() => frames(1)).toThrow("failed pin");
    const port = graph.blocks.getBlockState("a")?.getViewComponent()?.getAnchorPort("out");
    expect(port).toBeDefined();
    expect(port?.meta).toBeUndefined();
    graph.updateSettings({ useBlocksAnchors: false });
    frames(1);
    expect(port?.meta).toBeUndefined();
    expect(port?.owner).toBe(graph.blocks.getBlockState("a")?.getViewComponent());
  } finally {
    graph.unmount();
  }
});
