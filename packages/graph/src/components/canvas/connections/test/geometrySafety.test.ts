import { Graph } from "../../../../graph";
import { HitTest } from "../../../../services/HitTest";
import { TConnection } from "../../../../store/connection/ConnectionState";
import { Anchor } from "../../anchors";
import { Block } from "../../blocks/Block";
import { BlockConnection } from "../BlockConnection";
import { MultipointConnection } from "../MultipointConnection";
import type { ConnectionLine } from "../lines";
import type { TMultipointConnection } from "../types";

import { mountLine } from "./mountLine";

class TestHitTest extends HitTest {
  public flush() {
    this.processQueue.flush();
  }
}

const props = {
  id: "c",
  useBezier: false,
  bezierDirection: "horizontal" as const,
  showConnectionArrows: true,
  showConnectionLabels: true,
};
class TestConnection extends BlockConnection<TConnection> {
  public refresh() {
    this.updatePoints();
  }
  public endpointBlocks() {
    return [this.sourceBlock, this.targetBlock];
  }
  public bounds() {
    return this.getBBox();
  }
}

class TestMultipointConnection extends MultipointConnection {
  public refresh(): void {
    this.updatePoints();
  }
  public bounds(): Readonly<[number, number, number, number]> {
    return this.getBBox();
  }
  public get lineItem(): ConnectionLine {
    return this.line;
  }
}

test("missing endpoint geometry does not create an origin hitbox or visible path", () => {
  const graph = new Graph({ connections: [{ id: "c" }] });
  const view = mountLine(graph, TestConnection.create(props));
  view.refresh();
  expect(view.connectionPoints).toBeUndefined();
  expect(view.bounds()).toEqual([0, 0, 0, 0]);
  expect(view.isPathVisible()).toBe(false);
  expect(view.getSceneKey()).toBeUndefined();
  view.runtime.unmount(view);
  expect(view.isEntityAvailable()).toBe(false);
});

test.each([{ points: [] }, { points: [{ x: 1, y: 2 }] }])(
  "unresolved minimal multipoint geometry %j stays finite and invisible",
  ({ points }) => {
    const connection = { id: "c", points };
    const graph = new Graph({ connections: [connection] });
    const view = mountLine(graph, TestMultipointConnection.create(props));
    view.refresh();
    expect(view.getGeometry()).toBeUndefined();
    expect(view.lineItem.getPath()).toBeUndefined();
    expect(view.lineItem.getArrowPath()).toBeUndefined();
    expect(view.bounds().every(Number.isFinite)).toBe(true);
    expect(view.isPathVisible()).toBe(false);
    view.runtime.unmount(view);
  }
);

test("a geometry function that returns none leaves resolved endpoints invisible and without a hitbox", () => {
  const connection: TMultipointConnection = { id: "c", sourcePortId: "s", targetPortId: "t", points: [{ x: 1, y: 2 }] };
  const graph = new Graph({ connections: [connection] });
  const hitTest = new TestHitTest(graph);
  graph.hitTest = hitTest;
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  state.$sourcePortState.value.updatePort({ x: 10, y: 10, lookup: false });
  state.$targetPortState.value.updatePort({ x: 100, y: 100, lookup: false });
  const view = mountLine(graph, TestMultipointConnection.create(props));
  view.refresh();
  hitTest.flush();
  expect(view.connectionPoints).toBeDefined();
  expect(view.getGeometry()).toBeUndefined();
  expect(view.isPathVisible()).toBe(false);
  expect(view.getPathBounds()).toBeUndefined();
  expect(graph.hitTest.testBox({ minX: 0, minY: 0, maxX: 110, maxY: 110 })).not.toContain(view);
  view.runtime.unmount(view);
});

test("restoring endpoint geometry at unchanged coordinates restores hits in the same draw order", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const hitTest = new TestHitTest(graph);
  graph.hitTest = hitTest;
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const source = state.$sourcePortState.value;
  source.updatePort({ x: 10, y: 10, lookup: false });
  state.$targetPortState.value.updatePort({ x: 100, y: 100, lookup: false });
  const view = mountLine(graph, TestConnection.create(props));
  const search = { minX: 0, minY: 0, maxX: 110, maxY: 110 };
  view.refresh();
  hitTest.flush();
  const key = view.getSceneKey();
  if (!key) throw new Error("Expected a scene element for the resolved connection");
  const element = () => graph.scene.store.get(key.elementId);
  const order = element()?.order;
  expect(graph.hitTest.testBox(search)).toContain(view);
  source.removeOwner();
  view.refresh();
  hitTest.flush();
  expect(element()).toMatchObject({ hidden: true, order });
  expect(graph.hitTest.testBox(search)).not.toContain(view);
  source.updatePort({ lookup: false });
  view.refresh();
  hitTest.flush();
  expect(element()).toMatchObject({ hidden: false, order });
  expect(graph.hitTest.testBox(search)).toContain(view);
  view.runtime.unmount(view);
});

test("multipoint without points falls back to resolved endpoint geometry without viewport culling", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  state.$sourcePortState.value.updatePort({ x: 10, y: 10, lookup: false });
  state.$targetPortState.value.updatePort({ x: 100, y: 100, lookup: false });
  const view = mountLine(graph, TestMultipointConnection.create(props));
  view.refresh();
  const cameraCheck = jest.spyOn(graph.cameraService, "isRectVisible").mockReturnValue(false);
  expect(view.isPathVisible()).toBe(true);
  expect(cameraCheck).not.toHaveBeenCalled();
  expect(view.bounds()).toEqual([10, 10, 100, 100]);
  expect(view.lineItem.getPath()?.lineTo).toHaveBeenCalled();
  expect(view.lineItem.getArrowPath()?.lineTo).toHaveBeenCalled();
  view.runtime.unmount(view);
});

test("view endpoint points do not alias port geometry", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  state.$sourcePortState.value.updatePort({ x: 10, y: 20, lookup: false });
  state.$targetPortState.value.updatePort({ x: 100, y: 200, lookup: false });
  const view = mountLine(graph, TestConnection.create(props));
  view.refresh();
  if (!view.connectionPoints) throw new Error("Expected geometry");
  view.connectionPoints[0].x = -1;
  view.connectionPoints[1].y = -2;
  expect(state.$sourcePortState.value.$point.value).toEqual({ x: 10, y: 20 });
  expect(state.$targetPortState.value.$point.value).toEqual({ x: 100, y: 200 });
  view.runtime.unmount(view);
});

test("legacy block getters resolve anchor-owned endpoints", () => {
  const graph = new Graph({
    blocks: [
      {
        id: "s",
        is: "Block",
        name: "Source",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        anchors: [{ id: "out", blockId: "s", type: "OUT" }],
      },
      {
        id: "t",
        is: "Block",
        name: "Target",
        x: 200,
        y: 0,
        width: 100,
        height: 100,
        anchors: [{ id: "in", blockId: "t", type: "IN" }],
      },
    ],
    connections: [{ id: "c", sourceBlockId: "s", sourceAnchorId: "out", targetBlockId: "t", targetAnchorId: "in" }],
  });
  const source = graph.scene.runtime.mount(Block.create({ id: "s" }), graph.getGraphLayer().context);
  const target = graph.scene.runtime.mount(Block.create({ id: "t" }), graph.getGraphLayer().context);
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  graph.updateSettings({ useBlocksAnchors: true });
  graph.cameraService.set({ x: 0, y: 0, scale: 1, width: 1000, height: 800 });
  graph.scene.runtime.flush();
  expect(source.getAnchor("out")).toBeInstanceOf(Anchor);
  expect(target.getAnchor("in")).toBeInstanceOf(Anchor);
  const view = mountLine(graph, TestConnection.create(props));
  expect(view.endpointBlocks()).toEqual([source, target]);
  view.runtime.unmount(view);
  source.runtime.unmount(source);
  target.runtime.unmount(target);
});
