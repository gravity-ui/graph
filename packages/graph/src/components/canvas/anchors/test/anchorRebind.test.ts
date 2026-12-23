import { Graph } from "../../../../graph";
import { globalScheduler } from "../../../../lib/Scheduler";
import { hoveredTag, selectedTag } from "../../../../services/tags/builtinTags";
import { anchorEntityId } from "../../../../store/anchor/anchorEntityId";
import { createAnchorPortId } from "../../../../store/connection/port/utils";
import { ECanDrag } from "../../../../store/settings";
import { pointer, pointerRoot } from "../../../../test/pointer";
import type { TBlock } from "../../blocks/Block";
import { Anchor } from "../index";
import type { TAnchor } from "../index";

/** Schematic (0.225 to 0.7): stock anchors are created and hit. */
const NEAR = 0.5;
/** Minimalistic (below 0.225): stock anchors are not created. */
const FAR = 0.1;

const IN: TAnchor = { id: "in", blockId: "a", type: "IN" };
const OUT: TAnchor = { id: "out", blockId: "a", type: "OUT" };
const EXTRA: TAnchor = { id: "extra", blockId: "a", type: "IN", index: 1 };

const block = (id: string, x: number, anchors: TAnchor[]): TBlock => ({
  id,
  is: "Block",
  name: id,
  x,
  y: 100,
  width: 200,
  height: 100,
  anchors,
});

function frames(count = 6): void {
  for (let i = 0; i < count; i++) globalScheduler.performUpdate();
}

describe("anchors follow the lifetime of the owner and of each local id", () => {
  let graph: Graph;

  /** Blocks a (x 100..300, anchors in at (100, 188) and out at (300, 188)) and b (x 600..800, out at (800, 188)). */
  function start(scale = NEAR): void {
    const root = pointerRoot();
    Object.defineProperties(root, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
    graph = new Graph(
      {
        settings: { useBlocksAnchors: true, canDrag: ECanDrag.ALL, input: { dragThreshold: 0 } },
      },
      root
    );
    graph.setEntities({
      blocks: [block("a", 100, [IN, OUT]), block("b", 600, [{ id: "out", blockId: "b", type: "OUT" }])],
      connections: [],
    });
    graph.cameraService.set({ width: 1000, height: 800, x: 0, y: 0, scale });
    graph.start();
    frames();
  }

  const stateOf = (blockId: string) => {
    const state = graph.blocks.getBlockState(blockId);
    if (!state) throw new Error("Missing block");
    return state;
  };
  const selected = () => graph.scene.tags.peekOf("anchor", anchorEntityId("a", "out")).has(selectedTag);
  const viewOf = (blockId: string, anchorId: string): Anchor => {
    const view = stateOf(blockId).getViewComponent()?.getAnchor(anchorId);
    if (!view) throw new Error("Missing anchor");
    return view;
  };
  /** Removes block a and adds it back with the same id and these anchors, with no frame in between. */
  const readd = (anchors: TAnchor[]): void => {
    graph.rootStore.blocksList.deleteBlocks(["a"]);
    graph.rootStore.blocksList.addBlock(block("a", 100, anchors));
  };
  /** The client point of a world point (camera at the origin, scale 0.5). */
  const client = (x: number, y: number): PointerEventInit => ({ clientX: x * NEAR, clientY: y * NEAR });

  afterEach(() => {
    graph.unmount();
    jest.restoreAllMocks();
  });

  it("retires the old instance before the next commit and binds the replacement", () => {
    start();
    const oldState = stateOf("a");
    const component = viewOf("a", "out");
    readd([IN, OUT]);
    expect(component.isEntityAvailable()).toBe(false);
    expect(component.getEntityBinding()).toBeUndefined();
    frames();
    const next = stateOf("a");
    const current = viewOf("a", "out");
    expect(next).not.toBe(oldState);
    expect(component.isMounted()).toBe(false);
    expect(oldState.getViewComponent()).toBeUndefined();
    expect(current).not.toBe(component);
    expect(current.getBlockState()).toBe(next);
    expect(current.isEntityAvailable()).toBe(true);
    expect(current.getEntityId()).toBe(anchorEntityId("a", "out"));
  });

  it("replaces instances after setEntities and after an id left and came back before a frame", () => {
    start();
    const component = viewOf("a", "out");
    graph.setEntities({ blocks: [], connections: [] });
    graph.setEntities({ blocks: [block("a", 100, [IN, OUT])], connections: [] });
    frames();
    const owner = stateOf("a");
    const before = viewOf("a", "out");
    expect(component.isMounted()).toBe(false);
    expect(before).not.toBe(component);
    expect(before.getBlockState()).toBe(owner);
    graph.api.updateBlock({ id: "a", anchors: [IN] });
    graph.api.updateBlock({ id: "a", anchors: [IN, OUT] });
    expect(before.isEntityAvailable()).toBe(false);
    expect(owner.getViewComponent()?.getAnchor("out")).toBeUndefined();
    frames();
    const current = viewOf("a", "out");
    expect(before.isMounted()).toBe(false);
    expect(current).not.toBe(before);
    expect(current.getBlockState()).toBe(owner);
    expect(current.isEntityAvailable()).toBe(true);
    expect(current.getPorts()[0]?.owner).toBe(current);
  });

  // `$sourceBlock`, `$targetBlock` and `$hidden` follow the endpoint component's state binding.
  it("leaves the block's old state naming nothing, and the connections' deprecated block getters name the new one", () => {
    start();
    graph.rootStore.connectionsList.setConnections([{ id: "c", sourceBlockId: "b", targetBlockId: "a" }]);
    frames();
    const connection = graph.rootStore.connectionsList.getConnectionState("c");
    const stop = connection?.$targetBlock.subscribe(() => undefined);
    const oldBlockState = graph.rootStore.blocksList.getBlockState("a");
    const blockView = oldBlockState?.getViewComponent();
    expect(connection?.$targetBlock.value === oldBlockState).toBe(true);
    readd([IN, OUT]);
    frames();
    const newBlockState = graph.rootStore.blocksList.getBlockState("a");
    const next = newBlockState?.getViewComponent();
    expect(next).not.toBe(blockView);
    expect(blockView?.isMounted()).toBe(false);
    expect(next?.connectedState).toBe(newBlockState);
    expect(oldBlockState?.getViewComponent()).toBeUndefined();
    expect(connection?.$targetBlock.value === newBlockState).toBe(true);
    // A move keeps it: the port's own state changes, the binding does not.
    graph.api.updateBlock({ id: "a", x: 150 });
    frames();
    expect(connection?.$targetBlock.value === newBlockState).toBe(true);
    expect(connection?.$targetBlock.value?.getViewComponent()).toBe(next);
    stop?.();
  });

  it("releases the port of an anchor a re-add left out while the block owned it, as for a list change", () => {
    // No anchor components at the minimalistic level: the block owns and positions the anchor ports.
    start(FAR);
    graph.rootStore.connectionsList.setConnections([
      { id: "c", sourceBlockId: "b", sourceAnchorId: "out", targetBlockId: "a", targetAnchorId: "in" },
    ]);
    frames();
    const blockView = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent();
    const port = graph.rootStore.connectionsList.getPort(createAnchorPortId("a", "in"));
    expect(blockView !== undefined && port?.owner === blockView).toBe(true);
    readd([OUT]);
    frames();
    // The connection observes the port, so it stays, without an owner: hidden, as after a frame between the removal
    // and the re-add, or after `updateBlock` without the anchor.
    expect(graph.rootStore.connectionsList.getPort(createAnchorPortId("a", "in")) === port).toBe(true);
    expect(port?.owner).toBeUndefined();
    expect(port?.lookup).toBe(true);
    expect(blockView?.getPorts().some((each) => each.id === createAnchorPortId("a", "in"))).toBe(false);
  });

  it("exposes only the selected replacement and ignores a retired view's selection request", () => {
    start();
    const old = viewOf("a", "out");
    readd([IN, OUT]);
    frames();
    const current = viewOf("a", "out");
    const local = current.state;
    graph.blocks.setAnchorSelection("a", "out", true);
    frames();
    expect(selected()).toBe(true);
    expect(graph.selectionService.$selectedComponents.value).toHaveLength(1);
    expect(graph.selectionService.$selectedComponents.value[0]).toBe(current);
    old.toggleSelected();
    frames();
    expect(selected()).toBe(true);
    expect(current.state).toBe(local);
    expect("selected" in local).toBe(false);
  });

  it("toggles the new state's selection on a click through GraphLayer", () => {
    start();
    readd([IN, OUT]);
    frames();
    const component = viewOf("a", "out");
    const at = client(300, 188);
    pointer(graph, "pointermove", at);
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value === component).toBe(true);
    const click = (): void => {
      pointer(graph, "pointerdown", at);
      pointer(graph, "pointerup", at);

      frames();
    };
    click();
    expect(stateOf("a").isAnchorSelected("out")).toBe(true);
    expect(selected()).toBe(true);
    click();
    expect(stateOf("a").isAnchorSelected("out")).toBe(false);
  });

  it("accepts a drag that starts on it, and the drag moves the new block state", () => {
    start();
    readd([IN, OUT]);
    frames();
    const component = viewOf("a", "out");
    pointer(graph, "pointermove", client(300, 188));
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value === component).toBe(true);
    pointer(graph, "pointerdown", client(300, 188));
    // A stationary sample does nothing; displacement starts the drag and moves the block.
    pointer(document, "pointermove", { ...client(300, 188), buttons: 1 });
    pointer(document, "pointermove", { ...client(320, 188), buttons: 1 });
    const drag = graph.dragService.$state.value;
    expect(drag.isDragging).toBe(true);
    expect(drag.components.includes(component)).toBe(true);
    pointer(document, "pointerup", client(320, 188));
    frames();
    expect(graph.rootStore.blocksList.getBlockState("a")?.x).toBe(120);
  });

  it("keeps an unchanged owner and id bound through an update of its anchor data", () => {
    start();
    const otherState = stateOf("b");
    const other = viewOf("b", "out");
    const bind = jest.spyOn(otherState, "bindAnchorView");
    const unbind = jest.spyOn(otherState, "unbindAnchorView");
    readd([IN, OUT]);
    graph.api.updateBlock({ id: "b", anchors: [{ id: "out", blockId: "b", type: "OUT", index: 3 }] });
    frames();
    expect(stateOf("b")).toBe(otherState);
    expect(viewOf("b", "out")).toBe(other);
    expect(other.getBlockState()).toBe(otherState);
    expect(other.model.index).toBe(3);
    expect(bind).not.toHaveBeenCalled();
    expect(unbind).not.toHaveBeenCalled();
  });

  it("retains the unchanged anchor of a live owner when one id is removed and another added", () => {
    start();
    const removed = viewOf("a", "in");
    const kept = viewOf("a", "out");
    graph.api.updateBlock({ id: "a", anchors: [OUT, EXTRA] });
    frames();
    expect(removed.isMounted()).toBe(false);
    expect(stateOf("a").getViewComponent()?.getAnchor("in")).toBeUndefined();
    expect(viewOf("a", "out")).toBe(kept);
    expect(kept.getBlockState()).toBe(stateOf("a"));
    const added = viewOf("a", "extra");
    expect(added).not.toBe(removed);
    expect(added.getBlockState()).toBe(stateOf("a"));
    expect(kept.isEntityAvailable() && added.isEntityAvailable()).toBe(true);
    expect(graph.getElementOverPoint({ x: 300, y: 188 })).toBe(kept);
    expect(graph.getElementOverPoint({ x: 100, y: 188 })).toBe(added);
  });

  it("gives the ports of the anchors it drops back to the block, as for an anchor list change", () => {
    start();
    // Anchors are kept at the minimalistic level until their list changes; the re-add changes it, and at this level
    // stock anchors are not created again.
    graph.cameraService.set({ scale: FAR });
    frames();
    const component = viewOf("a", "out");
    readd([IN, OUT]);
    frames();
    expect(component.isMounted()).toBe(false);
    const blockView = graph.rootStore.blocksList.getBlockState("a")?.getViewComponent();
    const port = graph.rootStore.connectionsList.getPort(createAnchorPortId("a", "out"));
    expect(blockView !== undefined && port?.owner === blockView).toBe(true);
    expect(port?.lookup).toBe(false);
  });

  it("retargets a stationary pointer to a new instance of the same entity", () => {
    start();
    const component = viewOf("a", "out");
    pointer(graph, "pointermove", client(300, 188));
    graph.scheduler.performUpdate();
    expect(graph.input.$hoveredComponent.value === component).toBe(true);
    const tagged = (): boolean => graph.scene.tags.peekOf("anchor", anchorEntityId("a", "out")).has(hoveredTag);
    expect(tagged()).toBe(true);

    readd([IN, OUT]);
    frames();
    expect(component.isMounted()).toBe(false);
    expect(graph.input.$hoveredComponent.value === viewOf("a", "out")).toBe(true);
    expect(tagged()).toBe(true);
    // The pointer leaves: the tag goes from the same entity.
    pointer(graph, "pointermove", client(500, 500));
    graph.scheduler.performUpdate();
    expect(tagged()).toBe(false);
  });
});
