import React, { createRef } from "react";

import { Anchor, CanvasBlock, Graph, Layer, TBlock } from "@gravity-ui/graph";
import { act, render, waitFor } from "@testing-library/react";

import { GraphBlockAnchor } from "./Anchor";
import { GraphBlock } from "./Block";
import { GraphCanvas } from "./GraphCanvas";
import { GraphContextProvider } from "./GraphContext";
import { GraphLayer } from "./GraphLayer";
import { GraphPortal } from "./GraphPortal";
import { ReactLayer } from "./layer";

test("layer refs follow attachment, detachment and component cleanup", () => {
  const graph = new Graph({});
  const ref = createRef<Layer>();
  const { unmount } = render(
    <GraphContextProvider graph={graph}>
      <GraphLayer layer={Layer} ref={ref} />
    </GraphContextProvider>
  );
  expect(ref.current).toBeNull();
  act(() => graph.attach(document.createElement("div")));
  expect(ref.current).toBeInstanceOf(Layer);
  act(() => graph.detach());
  expect(ref.current).toBeNull();
  act(() => graph.attach(document.createElement("div")));
  expect(ref.current).toBeInstanceOf(Layer);
  unmount();
  expect(ref.current).toBeNull();
  graph.unmount();
});

test("GraphCanvas clears its React layer ref on cleanup and permits an omitted renderer", () => {
  const graph = new Graph({});
  const ref = { current: null as ReactLayer | null };
  const { unmount, getByText } = render(
    <GraphCanvas graph={graph} reactLayerRef={ref}>
      <GraphPortal>
        <span>portal</span>
      </GraphPortal>
    </GraphCanvas>
  );
  expect(ref.current).toBeInstanceOf(ReactLayer);
  expect(getByText("portal")).toBeInstanceOf(HTMLSpanElement);
  unmount();
  expect(ref.current).toBeNull();
  graph.unmount();
});

test("block DOM refs and anchor hooks follow missing, ready and removed entities", async () => {
  const graph = new Graph({});
  const block = {
    id: "block",
    is: "Block",
    name: "Block",
    x: 10,
    y: 20,
    width: 100,
    height: 80,
    anchors: [{ id: "anchor", blockId: "block", type: "IN" }],
  } satisfies TBlock;
  const ref = createRef<HTMLDivElement>();
  const { unmount, container } = render(
    <>
      <GraphBlock graph={graph} block={block} ref={ref}>
        <span>block</span>
      </GraphBlock>
      <GraphBlockAnchor graph={graph} anchor={block.anchors[0]} position="fixed" />
    </>
  );
  expect(ref.current).toBeNull();
  expect(container.querySelector(".graph-block-anchor")).toBeNull();
  act(() => {
    graph.attach(document.createElement("div"));
    graph.setEntities({ blocks: [block] });
    graph.start();
    graph.scheduler.performUpdate();
  });
  await waitFor(() => expect(ref.current).toBeInstanceOf(HTMLDivElement));
  const anchor = container.querySelector<HTMLDivElement>(".graph-block-anchor");
  expect(anchor).toBeInstanceOf(HTMLDivElement);
  expect(anchor?.style.getPropertyValue("--graph-block-anchor-x")).not.toBe("");
  act(() => graph.setEntities({ blocks: [] }));
  expect(ref.current).toBeNull();
  expect(container.querySelector(".graph-block-anchor")).toBeNull();
  unmount();
  graph.unmount();
});

test("anchor subscribes when its canvas view mounts after the React anchor", async () => {
  const block = {
    id: "late",
    is: "Block",
    name: "Late",
    x: 10,
    y: 20,
    width: 100,
    height: 80,
    anchors: [{ id: "anchor", blockId: "late", type: "IN" }],
  } satisfies TBlock;
  const graph = new Graph({ blocks: [block] });
  const { getByText, queryByText, unmount } = render(
    <GraphBlockAnchor graph={graph} anchor={block.anchors[0]} position="fixed">
      anchor
    </GraphBlockAnchor>
  );
  const element = getByText("anchor");
  expect(element.style.getPropertyValue("--graph-block-anchor-hover-scale")).toBe("");
  act(() => {
    graph.attach(document.createElement("div"));
    graph.start();
  });
  await waitFor(() => expect(element.style.getPropertyValue("--graph-block-anchor-hover-scale")).not.toBe(""));
  const state = graph.blocks.getBlockState(block.id);
  const view = state?.getViewComponent()?.getAnchor("anchor");
  if (!view || !state) throw new Error("Expected a ready anchor view");
  for (const scale of [0.5, 1, 0.5]) {
    act(() => {
      graph.cameraService.set({ x: 0, y: 0, scale, width: 800, height: 600 });
      graph.scheduler.performUpdate();
    });
    expect(element.style.getPropertyValue("--graph-block-anchor-hover-scale")).toBe(String(view.getHoverFactor()));
  }
  act(() => {
    // The default canvas anchor is hit at the schematic level.
    graph.cameraService.set({ x: 0, y: 0, scale: 0.5, width: 800, height: 600 });
    graph.scheduler.performUpdate();
    const { x, y } = view.getPosition();
    const [clientX, clientY] = graph.cameraService.getAbsoluteXY(x, y);
    graph.getGraphCanvas().dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerType: "mouse",
        pointerId: 1,
        clientX,
        clientY,
      })
    );
    graph.scheduler.performUpdate();
  });
  await waitFor(() => expect(element.classList.contains("graph-block-anchor-raised")).toBe(true));
  act(() => state.onAnchorSelected("anchor", true));
  expect(element.classList.contains("graph-block-anchor-selected")).toBe(true);
  act(() => {
    graph.updateSettings({ useBlocksAnchors: false });
    graph.scheduler.performUpdate();
  });
  expect(state.getViewComponent()?.getAnchor("anchor")).toBeUndefined();
  expect(element.classList.contains("graph-block-anchor-raised")).toBe(false);
  expect(element.style.getPropertyValue("--graph-block-anchor-hover-scale")).toBe("");
  act(() => graph.setEntities({ blocks: [] }));
  expect(queryByText("anchor")).toBeNull();
  unmount();
  graph.unmount();
});

test("the HTML render prop follows the port and committed props of the same live child", () => {
  const graph = new Graph({});
  const anchor = { id: "in", blockId: "read", type: "IN" };
  const block = { id: "read", is: "Block", name: "Read", x: 10, y: 20, width: 120, height: 100, anchors: [anchor] };
  const ui = render(
    <GraphBlockAnchor graph={graph} anchor={anchor} position="fixed">
      {(view) => (
        <span data-testid="data">
          {anchor.id}/{view.props?.size ?? "pending"}
        </span>
      )}
    </GraphBlockAnchor>
  );
  expect(ui.queryByTestId("data")).toBeNull();
  act(() => {
    graph.attach(document.createElement("div"));
    graph.setEntities({ blocks: [block] });
    graph.start();
    graph.cameraService.set({ scale: 0.1, x: 0, y: 0, width: 800, height: 600 });
    graph.scheduler.performUpdate();
  });
  const label = ui.getByTestId("data");
  expect(label.textContent).toBe("in/pending");
  act(() => {
    graph.cameraService.set({ scale: 0.5 });
    graph.scheduler.performUpdate();
  });
  const owner = graph.blocks.getBlockState("read")?.getViewComponent();
  const child = owner?.getAnchor("in");
  if (!child) throw new Error("Missing mounted anchor");
  expect(label.textContent).toBe("in/18");
  act(() => {
    child.setProps({ size: 12 });
    graph.scheduler.performUpdate();
  });
  expect(owner?.getAnchor("in")).toBe(child);
  expect(ui.getByTestId("data")).toBe(label);
  expect(label.textContent).toBe("in/12");
  ui.unmount();
  graph.unmount();
});

test("layer refs follow stop and direct detachment without a graph state change", () => {
  class BoundLayer extends Layer {
    public close = this.detachLayer.bind(this);
  }
  const graph = new Graph({});
  const ref = createRef<BoundLayer>();
  const { unmount } = render(
    <GraphContextProvider graph={graph}>
      <GraphLayer layer={BoundLayer} ref={ref} />
    </GraphContextProvider>
  );
  const root = document.createElement("div");
  act(() => graph.attach(root));
  const layer = ref.current;
  if (!layer) throw new Error("Expected attached layer");
  act(() => graph.stop());
  expect(ref.current).toBeNull();
  act(() => graph.attach(root));
  expect(ref.current).toBe(layer);
  act(() => graph.start());
  act(() => graph.stop());
  expect(ref.current).toBeNull();
  act(() => graph.start());
  expect(ref.current).toBe(layer);
  act(() => layer.close());
  expect(ref.current).toBeNull();
  act(() => layer.attachLayer(root));
  expect(ref.current).toBe(layer);
  act(() => graph.detachLayer(layer));
  expect(ref.current).toBeNull();
  unmount();
  graph.unmount();
});

test("a logical mount after React hides an early fallback, then exposes only the allowed levels", async () => {
  class Card extends CanvasBlock {
    protected override describeAnchor() {
      return Anchor.create({}, { lod: this.model.name === "hidden" ? [] : ["schematic"] });
    }
  }
  const block = {
    id: "a",
    is: "Card",
    name: "hidden",
    x: 20,
    y: 10,
    width: 100,
    height: 90,
    anchors: [{ id: "in", blockId: "a", type: "IN" }],
  };
  const graph = new Graph({ blocks: [block], settings: { blockComponents: { Card }, useBlocksAnchors: true } });
  const ui = render(
    <GraphBlockAnchor graph={graph} anchor={block.anchors[0]} position="fixed">
      <button>port</button>
    </GraphBlockAnchor>
  );
  expect(ui.queryByText("port")).not.toBeNull();
  act(() => {
    graph.attach(document.createElement("div"));
    graph.start();
    graph.cameraService.set({ scale: 0.5, width: 800, height: 600, x: 0, y: 0 });
    graph.scheduler.performUpdate();
  });
  await waitFor(() => expect(ui.queryByText("port")).toBeNull());
  const anchor = graph.getBlockComponent("a")?.getAnchor("in");
  expect(anchor?.isMounted()).toBe(true);
  act(() => {
    graph.api.updateBlock({ id: "a", name: "open" });
    graph.scheduler.performUpdate();
  });
  expect(ui.queryByText("port")).not.toBeNull();
  act(() => {
    graph.cameraService.set({ scale: 1 });
    graph.scheduler.performUpdate();
  });
  expect(ui.queryByText("port")).toBeNull();
  expect(graph.getBlockComponent("a")?.getAnchor("in")).toBe(anchor);
  ui.unmount();
  graph.unmount();
});
