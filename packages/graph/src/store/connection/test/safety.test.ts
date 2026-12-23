import { NEAR, frames, startAnchoredGraph } from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { Graph } from "../../../graph";
import { anchorEntityId } from "../../anchor/anchorEntityId";
import { PortState } from "../port/Port";

const block = { id: 0, is: "Block", name: "zero", x: 0, y: 0, width: 100, height: 100 };

test("zero IDs survive insertion and connection updates preserve identity", () => {
  const graph = new Graph({});
  expect(graph.api.addBlock(block)).toBe(0);
  expect(graph.api.addConnection({ id: 0, sourceBlockId: 0, targetBlockId: 0 })).toBe(0);
  const state = graph.connections.getConnectionState(0);
  graph.api.updateConnection(0, { id: "other" });
  expect(state?.id).toBe(0);
});

test("missing endpoints stay unresolved and are isolated between connections", () => {
  const graph = new Graph({});
  graph.api.addConnection({ id: "a" });
  graph.api.addConnection({ id: "b" });
  const a = graph.connections.getConnectionState("a");
  const b = graph.connections.getConnectionState("b");
  expect(a?.$geometry.value).toBeUndefined();
  expect(a?.$sourcePortId.value).not.toBe(b?.$sourcePortId.value);
  graph.connections.setConnections([]);
  expect(graph.connections.getAllPorts()).toHaveLength(0);
  // Retained state snapshots cannot resurrect port observers after deletion.
  expect(a?.$sourcePortState.value.observers.size).toBe(0);
  expect(graph.connections.getAllPorts()).toHaveLength(0);
});

test("port metadata replaces arbitrary consumer values and is preserved when omitted", () => {
  const port = new PortState<string>({ id: "p", x: 0, y: 0, meta: "old" });
  port.updatePort({ x: 10 });
  expect(port.meta).toBe("old");
  port.updatePort({ meta: "new" });
  expect(port.meta).toBe("new");
  port.updatePort({ meta: undefined });
  expect(port.meta).toBeUndefined();
});

test("geometry event excludes a block deleted by a block-change listener", () => {
  const graph = new Graph({ blocks: [block] });
  const changed = jest.fn();
  graph.on("blocks-geometry-change", changed);
  graph.on("block-change", () => graph.blocks.deleteBlocks([0]));
  graph.blocks.updatePosition(0, { x: 10, y: 20 });
  graph.blocks.flushBatchedBlocksGeometryEmit();
  expect(changed).not.toHaveBeenCalled();
  expect(graph.api.zoomToBlocks([0])).toBe(false);
});

test("changing endpoint releases old observers and explicit zero port IDs resolve", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: 0, targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const oldPort = state.$sourcePortState.value;
  expect(oldPort.id).toBe(0);
  graph.api.updateConnection("c", { sourcePortId: "next" });
  expect(state.$sourcePortState.value.id).toBe("next");
  expect(oldPort.observers.size).toBe(0);
  expect(graph.connections.getPort(0)).toBeUndefined();
});

test("replacing a connection snapshot keeps shared port observation until its last endpoint moves", () => {
  const initial = {
    id: 0,
    sourcePortId: 0,
    targetPortId: 0,
    label: "old",
    points: [{ x: 5, y: 10 }],
    styles: { background: "blue", selectedBackground: "red" },
  };
  const graph = new Graph({ connections: [initial] });
  const state = graph.connections.getConnectionState(0);
  if (!state) throw new Error("Expected connection");
  const shared = state.$sourcePortState.value;
  expect(state.$targetPortState.value).toBe(shared);
  shared.updatePort({ lookup: false });
  shared.delegate(new PortState({ id: "delegate", x: 10, y: 20 }));

  const next = { id: 0, sourceBlockId: "a", targetPortId: 0, styles: { background: "green" } };
  graph.setEntities({ connections: [next] });
  expect(graph.connections.getConnectionState(0)).toBe(state);
  expect(state.toJSON()).toStrictEqual(next);
  const source = state.$sourcePortState.value;
  expect(source.id).toBe("a_output");
  expect(shared.observers.has(state)).toBe(true);
  source.updatePort({ x: 30, y: 40, lookup: false });
  expect(state.$geometry.value).toEqual([
    { x: 30, y: 40 },
    { x: 10, y: 20 },
  ]);

  graph.setEntities({ connections: [{ id: 0, sourceBlockId: "a", targetBlockId: "b" }] });
  expect(state.$targetPortState.value.id).toBe("b_input");
  expect(shared.observers.has(state)).toBe(false);
  expect(graph.connections.getPort(0)).toBeUndefined();
  expect(state.$geometry.value).toBeUndefined();
});

test("destroyed connection cannot retain zero port observer or revive geometry", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: 0, targetPortId: 0 }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const port = state.$sourcePortState.value;
  port.updatePort({ x: 10, y: 10, lookup: false });
  expect(state.$geometry.value).toBeDefined();
  graph.connections.deleteConnections([state]);
  expect(port.observers.size).toBe(0);
  expect(state.$geometry.value).toBeUndefined();
});

test("retained block state cannot move a replacement with the same ID", () => {
  const graph = new Graph({ blocks: [block] });
  const previous = graph.blocks.getBlockState(0);
  graph.blocks.deleteBlocks([0]);
  graph.api.addBlock({ ...block, x: 50 });
  previous?.updateXY(999, 999, true);
  expect(graph.blocks.getBlockState(0)?.x).toBe(50);
});

test("removing a port immediately invalidates retained connection geometry", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  state.$sourcePortState.value.updatePort({ lookup: false });
  state.$targetPortState.value.updatePort({ lookup: false });
  expect(state.$geometry.value).toBeDefined();
  graph.connections.deletePorts(["s"]);
  expect(state.$geometry.value).toBeUndefined();
});

test("connection geometry waits for the final delegate and follows a replacement at the same position", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const source = state.$sourcePortState.value;
  source.updatePort({ x: 100, y: 200, lookup: false });
  state.$targetPortState.value.updatePort({ x: 500, y: 600, lookup: false });
  const middle = new PortState({ id: "middle", x: 0, y: 0, lookup: true });
  const first = new PortState({ id: "first", x: 300, y: 400, lookup: true });
  const second = new PortState({ id: "second", x: 300, y: 400 });
  middle.delegate(first);
  const changed = jest.fn();
  const stop = state.$geometry.subscribe(changed);
  try {
    source.delegate(middle);
    expect(changed).toHaveBeenLastCalledWith(undefined);
    first.updatePort({ lookup: false });
    expect(changed).toHaveBeenLastCalledWith([
      { x: 300, y: 400 },
      { x: 500, y: 600 },
    ]);

    middle.delegate(second);
    changed.mockClear();
    first.updatePort({ lookup: true });
    expect(changed).not.toHaveBeenCalled();
    second.setPoint(310, 410);
    expect(changed).toHaveBeenLastCalledWith([
      { x: 310, y: 410 },
      { x: 500, y: 600 },
    ]);

    source.updatePort({ lookup: true });
    expect(changed).toHaveBeenLastCalledWith(undefined);
  } finally {
    stop();
  }
});

test("zooming an empty rectangle before attachment keeps camera coordinates finite", () => {
  const graph = new Graph({});
  graph.api.zoomToRect({ x: 0, y: 0, width: 0, height: 0 });
  const camera = graph.cameraService.getCameraState();
  expect([camera.x, camera.y, camera.scale].every(Number.isFinite)).toBe(true);
});

test("a retired anchor cannot select a replacement with the same ID", () => {
  const anchor = { id: "a", blockId: 0, type: "OUT" };
  const graph = startAnchoredGraph([{ ...block, anchors: [anchor] }], NEAR);
  try {
    const state = graph.blocks.getBlockState(0);
    const previous = state?.getViewComponent()?.getAnchor("a");
    if (!previous || !state) throw new Error("Missing mounted anchor");
    state.updateAnchors([]);
    state.updateAnchors([anchor]);
    previous.toggleSelected();
    expect(graph.blocks.anchorSelectionBucket.isSelected(anchorEntityId(0, "a"))).toBe(false);
    frames();
    const replacement = state.getViewComponent()?.getAnchor("a");
    if (!replacement) throw new Error("Missing replacement");
    expect(replacement).not.toBe(previous);
    previous.toggleSelected();
    expect(state.isAnchorSelected("a")).toBe(false);
    replacement.toggleSelected();
    expect(state.isAnchorSelected("a")).toBe(true);
  } finally {
    graph.unmount();
  }
});

test("arbitrary anchor types produce finite per-type indexes", () => {
  const graph = new Graph({
    blocks: [
      {
        ...block,
        anchors: [
          { id: "a", blockId: 0, type: "constructor" },
          { id: "b", blockId: 0, type: "constructor" },
          { id: "c", blockId: 0, type: "__proto__" },
        ],
      },
    ],
  });
  expect(Array.from(graph.blocks.getBlockState(0)?.$anchorIndexs.value.values() ?? [])).toEqual([0, 1, 0]);
});

test("deleting a port releases observers even before connection destruction", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const port = state.$sourcePortState.value;
  expect(port.observers.has(state)).toBe(true);
  graph.connections.deletePorts(["s"]);
  graph.connections.deleteConnections([state]);
  expect(port.observers.size).toBe(0);
});

test("pending geometry cannot describe a replacement block", () => {
  const graph = new Graph({ blocks: [block] });
  const changed = jest.fn();
  graph.on("blocks-geometry-change", changed);
  graph.blocks.updatePosition(0, { x: 10, y: 20 });
  graph.blocks.deleteBlocks([0]);
  graph.api.addBlock({ ...block, x: 500, y: 500 });
  graph.blocks.flushBatchedBlocksGeometryEmit();
  expect(changed).not.toHaveBeenCalled();
});

test("repeated deletion of a retained connection state preserves its replacement", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "old", targetPortId: "t" }] });
  const previous = graph.connections.getConnectionState("c");
  if (!previous) throw new Error("Expected connection");
  graph.connections.deleteConnections([previous]);
  graph.api.addConnection({ id: "c", sourcePortId: "new", targetPortId: "t" });
  const current = graph.connections.getConnectionState("c");
  if (!current) throw new Error("Expected replacement");
  const port = current.$sourcePortState.value;
  graph.connections.deleteConnections([previous]);
  expect(graph.connections.getConnectionState("c")).toBe(current);
  expect(port.observers.has(current)).toBe(true);
});

test("plain object port metadata preserves symbol settings across plugin updates", () => {
  const snapping = Symbol("snapping");
  const port = new PortState<{ [snapping]?: { enabled: boolean }; label?: string }>({
    id: "p",
    x: 0,
    y: 0,
    meta: { [snapping]: { enabled: true } },
  });
  port.updatePort({ meta: { label: "plugin" } });
  expect(port.meta).toEqual({ [snapping]: { enabled: true }, label: "plugin" });
});

test("untyped null IDs and endpoints behave as omitted while zero IDs remain valid", () => {
  const graph = new Graph({});
  const id = graph.api.addConnection(
    JSON.parse(
      '{"id":null,"sourceBlockId":0,"targetBlockId":1,"sourceAnchorId":null,"targetAnchorId":null,"sourcePortId":null,"targetPortId":null}'
    )
  );
  expect(id).toBe("0:1");
  const state = graph.connections.getConnectionState(id);
  expect(state?.$sourcePortId.value).toBe("0_output");
  expect(state?.$targetPortId.value).toBe("1_input");
});

test("array port metadata is replaced without object spreading", () => {
  const port = new PortState<number[]>({ id: "p", x: 0, y: 0, meta: [1, 2] });
  port.updatePort({ meta: [3] });
  expect(port.meta).toEqual([3]);
});

test("plain metadata merge preserves an own __proto__ data property", () => {
  const port = new PortState<Record<string, unknown>>({ id: "p", x: 0, y: 0, meta: { label: "old" } });
  port.updatePort({ meta: JSON.parse('{"__proto__":{"label":"inherited"},"count":1}') });
  expect(Object.prototype.hasOwnProperty.call(port.meta, "__proto__")).toBe(true);
  expect(Object.getPrototypeOf(port.meta)).toBe(Object.prototype);
  expect(port.meta?.label).toBe("old");
});

test("deletion rejects a connection from another graph with the same ID", () => {
  const input = { connections: [{ id: "same", sourcePortId: "s", targetPortId: "t" }] };
  const first = new Graph(input);
  const second = new Graph(input);
  const local = first.connections.getConnectionState("same");
  const foreign = second.connections.getConnectionState("same");
  if (!local || !foreign) throw new Error("Expected connections");
  const localPort = local.$sourcePortState.value;
  const foreignPort = foreign.$sourcePortState.value;
  first.connections.deleteConnections([foreign]);
  expect(first.connections.getConnectionState("same")).toBe(local);
  expect(second.connections.getConnectionState("same")).toBe(foreign);
  expect(localPort.observers.has(local)).toBe(true);
  expect(foreignPort.observers.has(foreign)).toBe(true);
  expect(local.isAttached()).toBe(true);
  expect(foreign.isAttached()).toBe(true);
});

test("deletion removes an already destroyed connection registered in the receiving store", () => {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  const port = state.$sourcePortState.value;
  state.destroy();
  graph.connections.deleteConnections([state]);
  expect(graph.connections.getConnectionState("c")).toBeUndefined();
  expect(port.observers.size).toBe(0);
});
