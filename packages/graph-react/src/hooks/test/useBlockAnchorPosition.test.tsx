import React from "react";

import { Anchor, CanvasBlock, Graph, defineTag } from "@gravity-ui/graph";
import type { TAnchor, TAnchorProps, TBlock } from "@gravity-ui/graph";
import { act, fireEvent, render, waitFor } from "@testing-library/react";

import { GraphBlockAnchor } from "../../Anchor";
import { GraphBlock } from "../../Block";
import { GraphCanvas } from "../../GraphCanvas";
import type { ReactLayer } from "../../layer";
import { useBlockAnchorView, useSignal } from "../index";
import type { TBlockAnchorView } from "../index";
import { useBlockAnchorPosition } from "../useBlockAnchorPosition";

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

test("anchor position initializes when a nullable DOM ref mounts after anchor readiness", async () => {
  const graph = new Graph({ blocks: [block] });
  function AnchorContainer({ visible }: { visible: boolean }) {
    const ref = React.useRef<HTMLDivElement>(null);
    useBlockAnchorPosition(graph, block.anchors[0], ref);
    return visible ? <div ref={ref} data-testid="anchor" /> : null;
  }
  const { rerender, getByTestId, unmount } = render(<AnchorContainer visible={false} />);
  act(() => {
    graph.attach(document.createElement("div"));
    graph.start();
  });
  await waitFor(() =>
    expect(graph.blocks.getBlockState(block.id)?.getViewComponent()?.getAnchor("anchor")).toBeInstanceOf(Anchor)
  );
  rerender(<AnchorContainer visible />);
  expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-x")).not.toBe("");
  const initialY = getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-y");
  const view = graph.blocks.getBlockState(block.id)?.getViewComponent()?.getAnchor("anchor");
  if (!view) throw new Error("Expected a ready anchor view");
  const port = view.getPorts()[0];
  act(() => port.setPoint(port.x, port.y + 10));
  await waitFor(() =>
    expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-y")).not.toBe(initialY)
  );
  act(() => graph.api.updateBlock({ id: block.id, anchors: [] }));
  expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-y")).toBe("");
  unmount();
  graph.unmount();
});

class CustomLayout extends CanvasBlock {
  public override getAnchorPosition(anchor: TAnchor) {
    const point = super.getAnchorPosition(anchor);
    return { ...point, x: point.x + 7 };
  }
}

async function checkLazyPosition(custom: boolean) {
  // At the minimalistic level a block creates no anchor components (lazy anchors): the port, which the block
  // positions, places the anchor.
  const graph = new Graph({
    blocks: [block],
    settings: custom ? { blockComponents: { Block: CustomLayout } } : undefined,
  });
  graph.cameraService.set({ scale: 0.1 });
  function AnchorContainer() {
    const ref = React.useRef<HTMLDivElement>(null);
    useBlockAnchorPosition(graph, block.anchors[0], ref);
    return <div ref={ref} data-testid="anchor" />;
  }
  const { getByTestId, unmount } = render(<AnchorContainer />);
  act(() => {
    graph.attach(document.createElement("div"));
    graph.start();
  });
  await waitFor(() => expect(graph.rootStore.blocksList.getBlockState(block.id)?.getViewComponent()).toBeDefined());
  const state = graph.blocks.getBlockState(block.id);
  expect(state?.getViewComponent()?.getAnchor("anchor")).toBeUndefined();
  const offset = custom ? "7px" : "0px";
  await waitFor(() => expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-x")).toBe(offset));
  expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-y")).toBe("88px");
  act(() => graph.api.updateBlock({ id: block.id, x: 50 }));
  expect(getByTestId("anchor").style.getPropertyValue("--graph-block-anchor-x")).toBe(offset);
  expect(state?.getViewComponent()?.getAnchor("anchor")).toBeUndefined();
  unmount();
  graph.unmount();
}

test("anchor position follows the anchor's port while the block has no canvas anchor component", () =>
  checkLazyPosition(false));

test("standalone React anchors follow a custom port layout synchronously without an HTML block", () =>
  checkLazyPosition(true));

test("an export's temporary anchor components come and go without moving a React anchor", async () => {
  // toImage() at the schematic level from a minimalistic camera creates the block's anchor components for the draw
  // and drops them again: GraphBlockAnchor sees the component appear and go, and keeps its position.
  const graph = new Graph({ blocks: [block] });
  graph.cameraService.set({ scale: 0.1 });
  const { getByTestId, unmount } = render(
    <GraphBlockAnchor graph={graph} anchor={block.anchors[0]} position="fixed">
      <div data-testid="anchor-content" />
    </GraphBlockAnchor>
  );
  act(() => {
    graph.attach(document.createElement("div"));
    graph.start();
  });
  await waitFor(() => expect(graph.rootStore.blocksList.getBlockState(block.id)?.getViewComponent()).toBeDefined());
  const state = graph.blocks.getBlockState(block.id);
  if (!state) throw new Error("Expected the block model");
  const container = getByTestId("anchor-content").parentElement;
  if (!container) throw new Error("Expected the anchor container");
  await waitFor(() => expect(container.style.getPropertyValue("--graph-block-anchor-y")).toBe("88px"));
  const owner = state.getViewComponent();
  if (!owner) throw new Error("Missing mounted block");
  const port = owner.requireAnchorPort("anchor");
  expect(port.owner).toBe(owner);
  const transfers: unknown[] = [];
  const stop = port.$state.subscribe((value) => {
    if (transfers[transfers.length - 1] !== value.component) transfers.push(value.component);
  });
  act(() => {
    graph.scene.toImage({ rect: { x: 0, y: 0, width: 200, height: 200 }, scale: 0.5, level: "schematic" });
  });
  stop();
  expect(transfers).toHaveLength(3);
  expect(transfers[0]).toBe(owner);
  expect(transfers[1]).toBeInstanceOf(Anchor);
  expect(transfers[2]).toBe(owner);
  expect(owner.getAnchor("anchor")).toBeUndefined();
  expect(container.style.getPropertyValue("--graph-block-anchor-x")).toBe("0px");
  expect(container.style.getPropertyValue("--graph-block-anchor-y")).toBe("88px");
  expect(container.style.getPropertyValue("--graph-block-anchor-hover-scale")).toBe("");
  unmount();
  graph.unmount();
});

class CountingAnchor extends Anchor<TAnchorProps, { clicks?: number }> {
  public drawings = 0;
  protected increment = 1;

  public override applyClickDefault(): boolean {
    if (!this.props.disabled) {
      this.setState((prev: typeof this.state) => ({ ...prev, clicks: (prev.clicks ?? 0) + this.increment }));
    }
    return true;
  }

  protected override shouldRebuildDrawing(prev: { props: TAnchorProps }, next: { props: TAnchorProps }): boolean {
    return next.props.size !== prev.props.size;
  }

  protected override schematic() {
    this.drawings++;
    return super.schematic();
  }
}

class DoubleAnchor extends CountingAnchor {
  protected override increment = 2;
}

class ReadBlock extends CanvasBlock<TBlock<{ disabled?: boolean; double?: boolean }>> {
  protected override getAnchorClass() {
    return this.model.meta?.double ? DoubleAnchor : CountingAnchor;
  }

  protected override getAnchorProps(): Partial<TAnchorProps> {
    return { size: this.model.width === 140 ? 14 : 18, disabled: this.model.meta?.disabled };
  }

  public override getAnchorPosition(a: TAnchor) {
    const index = this.model.anchors?.findIndex(({ id }) => id === a.id) ?? 0;
    return { x: this.model.width, y: 52 + 36 * index };
  }
}

const data = { id: "data", blockId: "read", type: "OUT" };
const control = { ...data, id: "control" };
const read = { ...block, id: "read", is: "ReadBlock", x: 40, y: 40, width: 160, anchors: [data, control] };

function Label({
  graph,
  anchor = data,
  domKey,
  observe,
}: {
  graph: Graph;
  anchor?: TAnchor;
  domKey?: string;
  observe?: (snapshot: TBlockAnchorView | undefined) => void;
}) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const view = useBlockAnchorView(graph, anchor, ref);
  React.useLayoutEffect(() => {
    observe?.(view);
  }, [observe, view]);
  if (!(view?.anchor instanceof CountingAnchor)) return null;
  return (
    <button
      key={domKey}
      ref={ref}
      disabled={Boolean(view.props?.disabled)}
      onClick={() => view.invoke((current) => current.applyClickDefault())}
    >
      {view.anchor.state.clicks ?? 0}
    </button>
  );
}

describe("committed HTML anchor views", () => {
  let graph: Graph;
  let root: HTMLDivElement;
  let owner: ReadBlock;
  const frame = () => act(() => graph.scheduler.performUpdate());
  const current = () => {
    const anchor = owner.getAnchor(data.id);
    if (!(anchor instanceof CountingAnchor)) throw new Error("Missing counting anchor");
    return anchor;
  };
  function start(scale = 1) {
    root = document.body.appendChild(document.createElement("div"));
    jest.spyOn(root, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
    graph = new Graph({ settings: { useBlocksAnchors: true, blockComponents: { ReadBlock } } }, root);
    graph.setEntities({ blocks: [read] });
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, width: 800, height: 600, scale });
    frame();
    const view = graph.blocks.getBlockState(read.id)?.getViewComponent();
    if (!(view instanceof ReadBlock)) throw new Error("Missing read block");
    owner = view;
  }

  afterEach(() => {
    act(() => graph.unmount());
    root.remove();
  });

  it("uses the scene target once for a dot and the same behavior once for a label without drawing", () => {
    start();
    const anchor = current();
    const hits: unknown[] = [];
    graph.on("click", (event) => {
      hits.push(event.target);
    });
    const options = jest.fn();
    const html = (
      <GraphBlock graph={graph} block={read}>
        <GraphBlockAnchor graph={graph} anchor={data} position="absolute">
          <span data-testid="dot" />
        </GraphBlockAnchor>
        <Label graph={graph} />
        <button onClick={options}>Options</button>
      </GraphBlock>
    );
    const ui = render(html, { container: root.appendChild(document.createElement("div")) });
    frame();
    const press = (node: Element) => {
      const init = { pointerType: "mouse", pointerId: 1, isPrimary: true, clientX: 200, clientY: 92 };
      fireEvent.pointerDown(node, { ...init, buttons: 1 });
      fireEvent.pointerUp(node, init);
      fireEvent.click(node);
    };
    const before = anchor.drawings;
    const button = ui.getByRole("button", { name: "0" });
    press(ui.getByTestId("dot"));
    press(button);
    press(ui.getByRole("button", { name: "Options" }));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toBe(anchor);
    expect(options).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe("0");
    frame();
    expect(button.textContent).toBe("2");
    expect(anchor.state.clicks).toBe(2);
    expect(anchor.drawings).toBe(before);
    act(() => graph.api.updateBlock({ id: read.id, meta: { disabled: true } }));
    frame();
    expect(button.hasAttribute("disabled")).toBe(true);
    press(ui.getByTestId("dot"));
    frame();
    expect(anchor.state.clicks).toBe(2);
    act(() => graph.api.updateBlock({ id: read.id, meta: {}, anchors: [control, data] }));
    frame();
    expect(ui.getByRole("button", { name: "2" })).toBe(button);
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(current()).toBe(anchor);
    ui.unmount();
    anchor.applyClickDefault();
    frame();
    const back = render(<Label graph={graph} />);
    expect(back.getByRole("button").textContent).toBe("3");
    expect(current()).toBe(anchor);
    back.unmount();
  });

  it("follows a lazy port, then publishes final props, state, tags and position once per frame", () => {
    start(0.1);
    const port = owner.requireAnchorPort(data.id);
    const notifications: (TBlockAnchorView | undefined)[] = [];
    const sibling = jest.fn();
    const subscribe = graph.scene.onFrameEnd.bind(graph.scene);
    const stops: jest.Mock[] = [];
    const watch = jest.spyOn(graph.scene, "onFrameEnd").mockImplementation((listener) => {
      const stop = jest.fn(subscribe(listener));
      stops.push(stop);
      return stop;
    });
    const ui = render(
      <>
        <Label graph={graph} observe={(view) => notifications.push(view)} />
        <Label graph={graph} anchor={control} observe={sibling} />
      </>
    );
    expect(stops).toHaveLength(1);
    expect(ui.queryByRole("button")).toBeNull();
    expect(notifications[0]?.anchor).toBeUndefined();
    expect(notifications[0]?.position).toEqual({ x: 200, y: 92 });
    notifications.length = 0;
    act(() => graph.cameraService.set({ scale: 0.5 }));
    frame();
    const anchor = current();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.anchor).toBe(anchor);
    expect(anchor.port).toBe(port);
    const active = defineTag("active");
    notifications.length = 0;
    act(() => {
      anchor.applyClickDefault();
      graph.api.updateBlock({ id: read.id, width: 140 });
      graph.scene.tags.add(active, { anchor: [anchor.getEntityId()] });
    });
    expect(notifications).toHaveLength(0);
    frame();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.props).toBe(anchor.props);
    expect(notifications[0]?.props?.size).toBe(14);
    expect(notifications[0]?.state).toBe(anchor.state);
    expect(anchor.state.clicks).toBe(1);
    expect(notifications[0]?.position).toEqual({ x: 180, y: 92 });
    expect(notifications[0]?.tags.has(active)).toBe(true);
    sibling.mockClear();
    notifications.length = 0;
    anchor.applyClickDefault();
    frame();
    frame();
    expect(notifications).toHaveLength(1);
    act(() => graph.scene.tags.clear(active));
    frame();
    expect(notifications).toHaveLength(2);
    expect(notifications[1]?.tags.has(active)).toBe(false);
    act(() => port.setPoint(211, 121));
    frame();
    expect(notifications).toHaveLength(3);
    expect(notifications[2]?.position).toEqual({ x: 211, y: 121 });
    expect(sibling).not.toHaveBeenCalled();
    ui.unmount();
    expect(stops[0]).toHaveBeenCalledTimes(1);
    watch.mockRestore();
  });

  it("publishes the delegated point, tracks an owner move and restores its latest local position", () => {
    start();
    const child = current();
    const port = child.port;
    const target = owner.requireAnchorPort(control.id);
    let latest: TBlockAnchorView | undefined;
    const ui = render(
      <Label
        graph={graph}
        observe={(view) => {
          latest = view;
        }}
      />
    );
    act(() => port.delegate(target));
    frame();
    expect(latest?.anchor).toBe(child);
    expect(latest?.position).toEqual({ x: 200, y: 128 });
    expect(latest?.offset).toEqual({ x: 160, y: 88 });
    act(() => graph.api.updateBlock({ id: read.id, x: 60, width: 140 }));
    frame();
    expect(latest?.position).toEqual({ x: 200, y: 128 });
    expect(latest?.offset).toEqual({ x: 140, y: 88 });
    act(() => port.undelegate());
    frame();
    expect(latest?.position).toEqual({ x: 200, y: 92 });
    expect(latest?.offset).toEqual({ x: 140, y: 52 });
    expect(latest?.anchor).toBe(child);
    ui.unmount();
  });

  it("keeps an old callback inert when the same anchor id returns in one frame", () => {
    start();
    const old = current();
    let latest: TBlockAnchorView | undefined;
    const ui = render(
      <Label
        graph={graph}
        observe={(view) => {
          latest = view;
        }}
      />
    );
    const invoke = latest?.invoke;
    if (!invoke) throw new Error("No live control");
    const stale = jest.fn();
    act(() => {
      old.applyClickDefault();
      graph.api.updateBlock({ id: read.id, anchors: [control] });
      graph.api.updateBlock({ id: read.id, anchors: [data, control] });
      invoke(stale);
    });
    frame();
    expect(old.isMounted()).toBe(false);
    expect(current()).not.toBe(old);
    expect(latest?.anchor).toBe(current());
    expect(ui.getByRole("button").textContent).toBe("0");
    invoke(stale);
    expect(stale).not.toHaveBeenCalled();
    const live = jest.fn();
    latest?.invoke(live);
    expect(live).toHaveBeenCalledWith(current());
    ui.unmount();
  });

  it("uses the current tags on first render without republishing the initial snapshot", () => {
    start();
    const highlighted = defineTag("highlighted");
    const tagAddress = { anchor: [current().getEntityId()] };
    graph.scene.tags.add(highlighted, tagAddress);
    const notifications: (TBlockAnchorView | undefined)[] = [];
    const ui = render(<Label graph={graph} observe={(view) => notifications.push(view)} />);
    frame();
    expect(notifications[0]?.tags.has(highlighted)).toBe(true);
    expect(notifications).toHaveLength(1);
    ui.unmount();
  });

  it("does not publish an intermediate view when a React card observes the model before the graph frame", () => {
    start();
    const notifications: (TBlockAnchorView | undefined)[] = [];
    const observe = (view: TBlockAnchorView | undefined) => {
      notifications.push(view);
    };
    function Card() {
      const state = useSignal(owner.connectedState.$state);
      return <Label graph={graph} anchor={state.anchors?.[0]} observe={observe} />;
    }
    const ui = render(<Card />);
    notifications.length = 0;
    act(() => {
      current().applyClickDefault();
      graph.api.updateBlock({ id: read.id, width: 140 });
    });
    expect(notifications).toHaveLength(0);
    frame();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.props?.size).toBe(14);
    expect(ui.getByRole("button").textContent).toBe("1");
    ui.unmount();
  });

  it("rejects callbacks from replaced DOM, classes, deleted anchors and previous model lifetimes", () => {
    start();
    const first = current();
    let latest: TBlockAnchorView | undefined;
    const observe = (view: TBlockAnchorView | undefined) => {
      latest = view;
    };
    const capture = () => {
      if (!latest?.anchor) throw new Error("Missing mounted control");
      const live = jest.fn();
      latest.invoke(live);
      expect(live).toHaveBeenCalledTimes(1);
      return latest.invoke;
    };
    const label = (key: string) => <Label graph={graph} domKey={key} observe={observe} />;
    const ui = render(label("one"));
    const oldButton = ui.getByRole("button");
    const staleNode = capture();
    ui.rerender(label("two"));
    expect(ui.getByRole("button")).not.toBe(oldButton);
    const invalid = jest.fn();
    staleNode(invalid);
    fireEvent.click(ui.getByRole("button"));
    frame();
    expect(first.state.clicks).toBe(1);
    const oldView = capture();
    act(() => graph.api.updateBlock({ id: read.id, meta: { double: true } }));
    frame();
    expect(current()).toBeInstanceOf(DoubleAnchor);
    expect(current().port).toBe(first.port);
    expect(latest?.anchor).toBe(current());
    expect(ui.getByRole("button").textContent).toBe("0");
    oldView(invalid);
    fireEvent.click(ui.getByRole("button"));
    frame();
    expect(ui.getByRole("button").textContent).toBe("2");
    const oldAnchor = capture();
    act(() => {
      graph.api.updateBlock({ id: read.id, anchors: [control] });
      oldAnchor(invalid);
    });
    frame();
    expect(ui.queryByRole("button")).toBeNull();
    act(() => graph.api.updateBlock({ id: read.id, anchors: [data, control] }));
    frame();
    expect(ui.getByRole("button").textContent).toBe("0");
    oldAnchor(invalid);
    const oldModel = capture();
    act(() => {
      graph.setEntities({ blocks: [] });
      graph.setEntities({ blocks: [read] });
      oldModel(invalid);
    });
    frame();
    oldModel(invalid);
    expect(ui.getByRole("button").textContent).toBe("0");
    const afterUnmount = capture();
    ui.unmount();
    afterUnmount(invalid);
    expect(invalid).not.toHaveBeenCalled();
  });

  it("releases the HTML hold and its action on ReactLayer detach, then restores the same scene child", () => {
    root = document.body.appendChild(document.createElement("div"));
    graph = new Graph({ blocks: [read], settings: { useBlocksAnchors: true, blockComponents: { ReadBlock } } });
    const ref = { current: null as ReactLayer | null };
    let active: TBlockAnchorView | undefined;
    const observe = (view: TBlockAnchorView | undefined) => {
      active = view;
    };
    const ui = render(
      <GraphCanvas
        graph={graph}
        reactLayerRef={ref}
        renderBlock={(g, card) => (
          <GraphBlock graph={g} block={card}>
            <Label graph={g} observe={observe} />
          </GraphBlock>
        )}
      />,
      { container: root }
    );
    act(() => {
      graph.start();
      graph.cameraService.set({ x: 0, y: 0, scale: 1, width: 800, height: 600 });
    });
    frame();
    frame();
    const layer = ref.current;
    const view = graph.blocks.getBlockState(read.id)?.getViewComponent();
    if (!layer || !(view instanceof ReadBlock)) throw new Error("Missing mounted layer or block");
    const child = view.getAnchor(data.id);
    if (!(child instanceof CountingAnchor) || !active) throw new Error("Missing anchored control");
    expect(view.isHeldByHtml()).toBe(true);
    const button = ui.getByRole("button");
    fireEvent.click(button);
    frame();
    const stale = active.invoke;
    act(() => graph.detachLayer(layer));
    frame();
    expect(view.isHeldByHtml()).toBe(false);
    expect(button.isConnected).toBe(false);
    child.applyClickDefault();
    frame();
    act(() => graph.attachLayer(layer));
    frame();
    frame();
    expect(view.isHeldByHtml()).toBe(true);
    expect(view.getAnchor(data.id)).toBe(child);
    expect(ui.getByRole("button")).not.toBe(button);
    expect(ui.getByRole("button").textContent).toBe("2");
    const invalid = jest.fn();
    stale(invalid);
    expect(invalid).not.toHaveBeenCalled();
    fireEvent.click(ui.getByRole("button"));
    frame();
    expect(child.state.clicks).toBe(3);
    ui.unmount();
  });
});
