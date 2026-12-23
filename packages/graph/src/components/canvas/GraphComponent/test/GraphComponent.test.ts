import { Graph } from "../../../../graph";
import type { EventObserver, GraphEventMap, GraphEventName, GraphEventOptions } from "../../../../graphEvents";
import { globalScheduler } from "../../../../lib/Scheduler";
import { Component } from "../../../../lib/scene/Component";
import type { ComponentDispatchEvent } from "../../../../lib/scene/Component";
import { GraphComponent } from "../../../../lib/scene/GraphComponent";
import { GraphEvent } from "../../../../services/events/GraphEvent";
import { EAnchorType } from "../../../../store/anchor/Anchor";
import { Anchor } from "../../anchors";
import { Block, TBlock } from "../../blocks/Block";

class TestGraphComponent extends GraphComponent {
  public getEntityId(): string {
    return "test-id";
  }

  public subscribeGraphEvent<EventName extends GraphEventName>(
    eventName: EventName,
    handler: EventObserver<GraphEventMap[NoInfer<EventName>]>,
    options?: GraphEventOptions | boolean
  ): () => void {
    return this.onGraphEvent(eventName, handler, options);
  }

  public subscribeRootEvent<K extends keyof HTMLElementEventMap>(
    eventName: K,
    handler: (this: HTMLElement, ev: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean
  ): () => void {
    return this.onRootEvent(eventName, handler, options);
  }

  public changeVisibility(visible: boolean, options: { removeHitbox: boolean }): void {
    this.setVisibility(visible, options);
  }
}

const graphs: Graph[] = [];
afterEach(() => {
  jest.restoreAllMocks();
  graphs.splice(0).forEach((graph) => graph.unmount());
});

function createTestComponent(rootEl = document.createElement("div")) {
  const graph = new Graph({}, rootEl);
  graphs.push(graph);
  graph.start();
  const component = graph.scene.runtime.mount(TestGraphComponent.create({}));
  globalScheduler.performUpdate();
  const graphOff = jest.fn();
  const graphOn = jest.spyOn(graph, "on").mockReturnValue(graphOff);
  const hitTestRemove = jest.spyOn(graph.hitTest, "remove");
  const hitTestUpdate = jest.spyOn(graph.hitTest, "update");
  return { component, graph, graphOff, graphOn, hitTestRemove, hitTestUpdate };
}

describe("Component.setVisibility", () => {
  it("restores the same hit box when re-shown with removeHitbox", () => {
    const { component, hitTestRemove, hitTestUpdate } = createTestComponent();
    component.setHitBox(10, 20, 110, 70);

    component.changeVisibility(false, { removeHitbox: true });
    expect(hitTestRemove).toHaveBeenCalledWith(component.hitBox);

    hitTestUpdate.mockClear();
    component.changeVisibility(true, { removeHitbox: true });

    expect(component.getHitBox()).toEqual([10, 20, 100, 50]);
    expect(hitTestUpdate).toHaveBeenCalledTimes(1);
    expect(hitTestUpdate).toHaveBeenCalledWith(
      component.hitBox,
      expect.objectContaining({ minX: 10, minY: 20, maxX: 110, maxY: 70 }),
      true
    );
  });
});

describe("Component event helpers", () => {
  it("subscribes to graph events via onGraphEvent and cleans up on unmount", () => {
    const { component, graphOn, graphOff } = createTestComponent();

    const handler = { handleEvent: jest.fn() };

    component.subscribeGraphEvent("camera-change", handler);

    expect(graphOn).toHaveBeenCalledTimes(1);
    expect(graphOn).toHaveBeenCalledWith("camera-change", handler, undefined);

    component.runtime.unmount(component);

    expect(graphOff).toHaveBeenCalledTimes(1);
  });

  it("subscribes to root DOM events via onRootEvent and cleans up on unmount", () => {
    const rootEl = document.createElement("div");
    const { component } = createTestComponent(rootEl);
    const addSpy = jest.spyOn(rootEl, "addEventListener");
    const removeSpy = jest.spyOn(rootEl, "removeEventListener");

    const handler = jest.fn((event: MouseEvent) => {
      // Use event to keep types happy
      expect(event).toBeInstanceOf(MouseEvent);
    });

    component.subscribeRootEvent("click", handler);

    expect(addSpy).toHaveBeenCalledTimes(1);
    const [eventName, addListener] = addSpy.mock.calls[0];
    expect(eventName).toBe("click");
    expect(typeof addListener).toBe("function");

    const event = new MouseEvent("click");
    rootEl.dispatchEvent(event);
    expect(handler).toHaveBeenCalledTimes(1);

    component.runtime.unmount(component);

    expect(removeSpy).toHaveBeenCalledTimes(1);
    const [removedEventName, removeListener] = removeSpy.mock.calls[0];
    expect(removedEventName).toBe("click");
    expect(typeof removeListener).toBe("function");
  });
});

describe("Component.onUnmounted", () => {
  const block: TBlock = {
    id: "b1",
    is: "Block",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    name: "b1",
    anchors: [],
  };

  async function mountBlock(data: TBlock = block): Promise<{ graph: Graph; view: Block }> {
    const graph = new Graph({ blocks: [data], connections: [] }, document.createElement("div"));
    graphs.push(graph);
    graph.start();
    await new Promise<void>((resolve) => graph.hitTest.waitUsableRectUpdate(() => resolve()));
    const [view] = graph.getElementsOverRect({ x: 0, y: 0, width: 100, height: 50 }, [Block]);
    if (!view) throw new Error("Expected the block view to be mounted");
    return { graph, view };
  }

  function getAnchorViews(graph: Graph, ids: string[]): Anchor[] {
    const blockState = graph.rootStore.blocksList.getBlockState(block.id);
    return ids.map((id) => {
      const anchorView = blockState?.getViewComponent()?.getAnchor(id);
      if (!(anchorView instanceof Anchor)) throw new Error(`Expected anchor ${id} to be mounted`);
      return anchorView;
    });
  }

  function removeBlocks(graph: Graph): void {
    graph.setEntities({ blocks: [], connections: [] });
    globalScheduler.performUpdate();
    globalScheduler.performUpdate();
  }

  function dispatchUnmounted(view: Block): void {
    view.dispatchEvent(GraphEvent.create("graph-component-unmounted", view, {}, false));
  }

  it("runs registered callbacks exactly once when a mounted component is removed", async () => {
    const { graph, view } = await mountBlock();
    const onUnmounted = jest.fn();
    const listener = jest.fn<void, [ComponentDispatchEvent]>();
    view.onUnmounted(onUnmounted);
    view.addEventListener("graph-component-unmounted", listener);

    removeBlocks(graph);

    expect(graph.getElementsOverRect({ x: 0, y: 0, width: 100, height: 50 }, [Block])).not.toContain(view);
    expect(onUnmounted).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    // Identity, not toMatchObject: a deep match walks every path through the live graph's signal mesh.
    expect(listener.mock.calls[0][0].target).toBe(view);
    expect(listener.mock.calls[0][0].cancelable).toBe(false);

    dispatchUnmounted(view);
    expect(onUnmounted).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("runs callbacks of non-interactive components", async () => {
    const { graph, view } = await mountBlock();
    const onUnmounted = jest.fn();
    view.setInteractive(false);
    globalScheduler.performUpdate();
    expect(view.isInteractive()).toBe(false);
    view.onUnmounted(onUnmounted);

    removeBlocks(graph);

    expect(onUnmounted).toHaveBeenCalledTimes(1);
  });

  it("runs callbacks when the whole graph is unmounted", async () => {
    const { graph, view } = await mountBlock();
    const onUnmounted = jest.fn();
    view.onUnmounted(onUnmounted);

    graphs.splice(graphs.indexOf(graph), 1);
    graph.unmount();

    expect(onUnmounted).toHaveBeenCalledTimes(1);
  });

  it("does not run a parent's callback when its children are unmounted", async () => {
    const anchors = [
      { id: "a1", blockId: "b1", type: EAnchorType.IN },
      { id: "a2", blockId: "b1", type: EAnchorType.OUT },
    ];
    const { graph, view } = await mountBlock({ ...block, anchors });
    const anchorViews = getAnchorViews(graph, ["a1", "a2"]);
    const onBlockUnmounted = jest.fn();
    const onAnchorUnmounted = jest.fn();
    view.onUnmounted(onBlockUnmounted);
    anchorViews.forEach((anchorView) => anchorView.onUnmounted(onAnchorUnmounted));

    graph.setEntities({ blocks: [{ ...block, anchors: [anchors[0]] }], connections: [] });
    globalScheduler.performUpdate();
    globalScheduler.performUpdate();

    expect(anchorViews[1].isMounted()).toBe(false);
    expect(onAnchorUnmounted).toHaveBeenCalledTimes(1);
    expect(onBlockUnmounted).not.toHaveBeenCalled();

    removeBlocks(graph);

    expect(onAnchorUnmounted).toHaveBeenCalledTimes(2);
    expect(onBlockUnmounted).toHaveBeenCalledTimes(1);
  });

  it("runs a parent's callback once when it is unmounted together with its children", async () => {
    const anchors = [{ id: "a1", blockId: "b1", type: EAnchorType.IN }];
    const { graph, view } = await mountBlock({ ...block, anchors });
    expect(getAnchorViews(graph, ["a1"])).toHaveLength(1);
    const onBlockUnmounted = jest.fn();
    view.onUnmounted(onBlockUnmounted);

    removeBlocks(graph);

    expect(onBlockUnmounted).toHaveBeenCalledTimes(1);
  });

  it("does not dispatch again when a callback unmounts its own component", async () => {
    const { view } = await mountBlock();
    const onUnmounted = jest.fn(() => view.runtime.unmount(view));
    view.onUnmounted(onUnmounted);

    // Graph cleanup may try to release the same view a second time.
    expect(() => view.runtime.unmount(view)).not.toThrow();
    expect(onUnmounted).toHaveBeenCalledTimes(1);

    dispatchUnmounted(view);
    expect(onUnmounted).toHaveBeenCalledTimes(1);
  });

  it("still bubbles the event to evented ancestors", () => {
    class Parent extends Component {
      protected override updateChildren() {
        return [TestGraphComponent.create({}, { key: "child" })];
      }
    }
    const graph = new Graph({}, document.createElement("div"));
    graphs.push(graph);
    graph.start();
    const evented = graph.scene.runtime.mount(Parent.create({}));
    globalScheduler.performUpdate();
    const child = evented.getChild("child");
    if (!(child instanceof TestGraphComponent)) throw new Error("Missing child");
    const ancestorListener = jest.fn<void, [ComponentDispatchEvent]>();
    evented.addEventListener("graph-component-unmounted", ancestorListener);

    graph.scene.runtime.unmount(child);

    expect(ancestorListener).toHaveBeenCalledTimes(1);
    expect(ancestorListener.mock.calls[0][0].target).toBe(child);
  });

  it("clears listeners even when an unmount callback throws", async () => {
    const { view } = await mountBlock();
    const failing = jest.fn(() => {
      throw new Error("listener failed");
    });
    view.onUnmounted(failing);

    // Graph cleanup may try to release the same view a second time.
    expect(() => view.runtime.unmount(view)).toThrow("listener failed");
    expect(failing).toHaveBeenCalledTimes(1);

    dispatchUnmounted(view);
    expect(failing).toHaveBeenCalledTimes(1);
  });
});
