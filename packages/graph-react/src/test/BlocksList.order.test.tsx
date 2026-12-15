import React from "react";

import { Graph, TBlock, TBlockId } from "@gravity-ui/graph";
import { act, render } from "@testing-library/react";

import { BlocksList } from "../BlocksList";

const block = (id: TBlockId, name = typeof id + "-" + id): TBlock => ({
  id,
  is: "Block",
  name,
  x: 0,
  y: 0,
  width: 100,
  height: 60,
  anchors: [],
});

describe("BlocksList DOM order", () => {
  let graph: Graph;
  let root: HTMLDivElement;
  let ids: TBlockId[];
  const state = (id: TBlockId) => graph.rootStore.blocksList.getBlockState(id);
  const frame = () => graph.scheduler.performUpdate();
  const frames = () => {
    for (let i = 0; i < 4; i++) act(frame);
  };
  const request = (...next: TBlockId[]) => {
    ids = next;
    graph.cameraService.set({ x: graph.$camera.peek().x - 1 });
    graph.scheduler.performUpdate();
  };
  const mount = (enabled?: boolean) => {
    const view = render(
      <BlocksList
        graphObject={graph}
        preserveBlockDomOrder={enabled}
        renderBlock={(_, current) => <input aria-label={current.name} />}
      />
    );
    frames();
    const parent = view.container.firstElementChild;
    if (!parent) throw new Error("Missing list");
    const order = () => Array.from(parent.children, (el) => el.getAttribute("aria-label"));
    const observer = new MutationObserver(() => {});
    observer.observe(parent, { childList: true });
    const mutations = () =>
      observer
        .takeRecords()
        .map(({ addedNodes, removedNodes }) => [
          addedNodes[0] ? "+" : "-",
          ((addedNodes[0] || removedNodes[0]) as Element).getAttribute("aria-label"),
        ]);
    return { ...view, order, mutations };
  };

  beforeEach(() => {
    graph = new Graph({ blocks: [block("a"), block(1), block("1"), block("b"), block("c")] });
    root = document.createElement("div");
    document.body.appendChild(root);
    graph.attach(root);
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: 1, width: 800, height: 600 });
    frames();
    ids = ["a", 1, "1", "b"];
    // Provide the viewport result in arbitrary traversal order, independently of the RBush version.
    const views = new Map(graph.rootStore.blocksList.$blocks.peek().map((item) => [item.id, item.getViewComponent()]));
    jest.spyOn(graph, "getComponentsInViewport").mockImplementation(() =>
      ids.map((id) => {
        const view = views.get(id);
        if (!view) throw new Error("Missing view");
        return view;
      })
    );
  });
  afterEach(() => {
    jest.restoreAllMocks();
    act(() => graph.unmount());
    root.remove();
  });

  it("keeps viewport traversal order on a list change by default", () => {
    const { order, unmount } = mount();
    act(() => request("b", "c", "1", 1));
    expect(order()).toEqual(["string-b", "string-c", "string-1", "number-1"]);
    unmount();
  });

  it("only touches entering and leaving nodes, including a return and two distinct forms of 1", () => {
    const { getByLabelText, order, mutations, unmount } = mount(true);
    const input = getByLabelText("number-1") as HTMLInputElement;
    input.focus();
    input.value = "draft";
    input.setSelectionRange(1, 4);
    act(() => request("b", "1", 1, "a"));
    expect(mutations()).toEqual([]);
    act(() => request("b", "c", "1", 1));
    expect(mutations()).toEqual([
      ["-", "string-a"],
      ["+", "string-c"],
    ]);
    expect(order()).toEqual(["number-1", "string-c", "string-1", "string-b"]);
    act(() => request("a", "1", 1, "b"));
    expect(mutations()).toEqual([
      ["-", "string-c"],
      ["+", "string-a"],
    ]);
    expect(order()).toEqual(["string-a", "number-1", "string-1", "string-b"]);
    expect(document.activeElement).toBe(input);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["draft", 1, 4]);
    unmount();
  });

  it("keeps a key in its slot but subscribes to the new state on replacement", () => {
    const { getByLabelText, mutations, unmount } = mount(true);
    const old = state(1);
    const input = getByLabelText("number-1");
    input.focus();
    act(() => {
      graph.rootStore.blocksList.deleteBlocks([1]);
      graph.rootStore.blocksList.addBlock(block(1, "replacement"));
      ids = ["b", "1", "a", 1];
    });
    frames();
    expect(state(1)).not.toBe(old);
    expect(getByLabelText("replacement")).toBe(input);
    expect(mutations()).toEqual([]);
    act(() => graph.api.updateBlock({ id: 1, name: "fresh" }));
    frames();
    expect(getByLabelText("fresh")).toBe(input);
    expect(document.activeElement).toBe(input);
    unmount();
  });

  it("preserves the mounted order if a superseded viewport temporarily omitted a key", () => {
    const { mutations, unmount } = mount(true);
    act(() => {
      request(1, "1", "b");
      request("b", "a", 1, "1");
    });
    expect(mutations()).toEqual([]);
    unmount();
  });
});
