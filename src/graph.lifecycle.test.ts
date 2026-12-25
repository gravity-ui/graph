import { Graph } from "./graph";
import { globalScheduler } from "./lib/Scheduler";

describe("Graph lifecycle", () => {
  const schedulerCounts = () => globalScheduler.getSchedulers().map((queue) => queue.length);

  it("does not register layers before a graph is attached", () => {
    const before = schedulerCounts();
    const graph = new Graph({});
    try {
      expect(schedulerCounts()).toEqual(before);
    } finally {
      graph.unmount();
    }
  });

  it("releases layer and pending work registrations without another animation frame", () => {
    const before = schedulerCounts();
    const graph = new Graph(
      { blocks: [{ id: "a", is: "Block", name: "A", x: 0, y: 0, width: 100, height: 100, anchors: [] }] },
      document.createElement("div")
    );
    graph.start();
    globalScheduler.performUpdate();
    expect(graph.blocks.getBlockState("a").getViewComponent()).toBeDefined();

    graph.unmount();

    expect(schedulerCounts()).toEqual(before);
  });

  it("stops forwarding key events from the original document on detach", () => {
    const graph = new Graph({}, document.createElement("div"));
    const onPress = jest.fn();
    const onRelease = jest.fn();
    graph.keyboardService.onPress("a", onPress);
    graph.keyboardService.onRelease("a", onRelease);
    const sendKeys = () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "a" }));
    };
    graph.start();
    sendKeys();
    graph.detach();
    sendKeys();
    graph.unmount();

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it("resumes rendering exactly once after detaching and reattaching a layer", () => {
    const root = document.createElement("div");
    const graph = new Graph({}, root);
    graph.start();
    globalScheduler.performUpdate();
    const layer = graph.getGraphLayer();
    const iterate = jest.spyOn(layer, "iterate");
    try {
      layer.detachLayer();
      layer.performRender();
      globalScheduler.performUpdate();
      expect(iterate).not.toHaveBeenCalled();

      layer.attachLayer(root);
      globalScheduler.performUpdate();
      expect(iterate).toHaveBeenCalledTimes(1);
    } finally {
      graph.unmount();
    }
  });
});
