import { Graph } from "./graph";
import { globalScheduler } from "./lib/Scheduler";
import { pointer, pointerRoot } from "./test/pointer";

// colors-changed is a representative event for capture, once and abort cleanup.
// Payload assertions verify that function/object listeners receive the original dispatched event.

test("graph subscriptions remove capturing function and object listeners", () => {
  const graph = new Graph({});
  const detail = { colors: graph.graphColors };
  const listener = jest.fn();
  const object = { handleEvent: jest.fn() };
  const removeFunction = graph.on("colors-changed", listener, { capture: true });
  const removeObject = graph.on("colors-changed", object, true);
  const emitted = graph.emit("colors-changed", detail);
  expect(listener).toHaveBeenCalledWith(emitted);
  expect(object.handleEvent).toHaveBeenCalledWith(emitted);
  removeFunction();
  removeFunction();
  removeObject();
  graph.emit("colors-changed", detail);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(object.handleEvent).toHaveBeenCalledTimes(1);
  graph.unmount();
});

test("graph subscriptions preserve once, explicit off and abort semantics", () => {
  const graph = new Graph({});
  const detail = { colors: graph.graphColors };
  const once = { handleEvent: jest.fn() };
  const listener = jest.fn();
  const aborted = jest.fn();
  const controller = new AbortController();
  graph.on("colors-changed", once, { once: true });
  graph.on("colors-changed", listener);
  graph.on("colors-changed", aborted, { signal: controller.signal });
  graph.emit("colors-changed", detail);
  graph.off("colors-changed", listener);
  controller.abort();
  graph.emit("colors-changed", detail);
  expect(once.handleEvent).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(aborted).toHaveBeenCalledTimes(1);
  graph.unmount();
});

test("unsubscribe snapshots capture and off accepts matching capture options", () => {
  const graph = new Graph({});
  const listener = jest.fn();
  const options = { capture: true };
  const remove = graph.on("state-change", listener, options);
  options.capture = false;
  remove();
  graph.emit("state-change", { state: graph.state });
  expect(listener).not.toHaveBeenCalled();
  graph.on("state-change", listener, true);
  graph.off("state-change", listener, true);
  graph.emit("state-change", { state: graph.state });
  expect(listener).not.toHaveBeenCalled();
  graph.unmount();
});

test("afterDispatch sees the emitted event after a stopped route and off removes only its subscription", () => {
  const graph = new Graph({});
  const detail = { colors: graph.graphColors };
  const listener = jest.fn();
  graph.on("colors-changed", (event) => event.stopPropagation(), { capture: true, once: true });
  graph.on("colors-changed", listener);
  graph.on("colors-changed", listener, { afterDispatch: true });

  const stopped = graph.emit("colors-changed", detail);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.calls[0][0]).toBe(stopped);
  expect(stopped.propagationStopped).toBe(true);

  graph.off("colors-changed", listener, { afterDispatch: true });
  const next = graph.emit("colors-changed", detail);
  expect(listener).toHaveBeenCalledTimes(2);
  expect(listener.mock.calls[1][0]).toBe(next);
  graph.unmount();
});

test("afterDispatch cannot veto a camera proposal, even when it emits nested events", () => {
  const graph = new Graph({});
  const before = graph.$camera.peek();
  graph.on("colors-changed", (event) => event.preventDefault());
  graph.on(
    "camera-change",
    (event) => {
      expect(event.currentTarget).toBe(graph);
      expect(graph.$camera.peek()).toBe(before);
      expect(graph.emit("colors-changed", { colors: graph.graphColors }).defaultPrevented).toBe(true);
      expect(event.currentTarget).toBe(graph);
      event.preventDefault();
      event.stopPropagation();
    },
    { afterDispatch: true }
  );
  const result = jest.fn();
  graph.on(
    "camera-change",
    ({ defaultPrevented, propagationStopped }) => {
      result(defaultPrevented, propagationStopped);
    },
    { afterDispatch: true }
  );

  graph.cameraService.move(20, 0);
  expect(result).toHaveBeenCalledWith(false, false);
  expect(graph.$camera.peek().x).toBe(before.x + 20);
  graph.unmount();
});

test("capture and afterDispatch cannot be combined", () => {
  const graph = new Graph({});
  expect(() => graph.on("colors-changed", () => {}, { capture: true, afterDispatch: true })).toThrow();
  graph.unmount();
});

test("graphs keep nested dispatch and teardown isolated", () => {
  const first = new Graph({});
  const second = new Graph({});
  const observed: Array<readonly [unknown, boolean, boolean]> = [];
  first.on(
    "colors-changed",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      second.emit("colors-changed", { colors: second.graphColors });
    },
    { capture: true }
  );
  first.on(
    "colors-changed",
    ({ currentTarget, defaultPrevented, propagationStopped }) => {
      observed.push([currentTarget, defaultPrevented, propagationStopped]);
    },
    { afterDispatch: true }
  );
  second.on(
    "colors-changed",
    ({ currentTarget, defaultPrevented, propagationStopped }) => {
      observed.push([currentTarget, defaultPrevented, propagationStopped]);
    },
    { afterDispatch: true }
  );
  try {
    first.emit("colors-changed", { colors: first.graphColors });
  } finally {
    first.unmount();
    try {
      second.emit("colors-changed", { colors: second.graphColors });
    } finally {
      second.unmount();
    }
  }
  expect(observed).toEqual([
    [second, false, false],
    [first, true, true],
    [second, false, false],
  ]);
});

test("an emitted event keeps its payload and destructurable controls across delivery", () => {
  const graph = new Graph({});
  const observed = jest.fn();
  graph.on(
    "colors-changed",
    ({ preventDefault, stopPropagation }) => {
      preventDefault();
      stopPropagation();
    },
    { capture: true }
  );
  graph.on(
    "colors-changed",
    (event) => observed(event, event.currentTarget, event.defaultPrevented, event.propagationStopped),
    { afterDispatch: true }
  );
  try {
    const event = graph.emit("colors-changed", { colors: graph.graphColors });
    expect(observed).toHaveBeenCalledWith(event, graph, true, true);
    expect(observed.mock.calls[0][0]).toBe(event);
    expect(event.target).toBe(graph);
    expect(event.currentTarget).toBeNull();
    expect(event.colors).toBe(graph.graphColors);
  } finally {
    graph.unmount();
  }
});

test("event payload fields cannot replace the prototype or override delivery state", () => {
  const graph = new Graph({});
  const observer = jest.fn();
  const prototypeField = {};
  const fields = {
    colors: graph.graphColors,
    ["__proto__"]: prototypeField,
    target: prototypeField,
    currentTarget: prototypeField,
    defaultPrevented: true,
  };
  graph.on("colors-changed", observer);
  try {
    const event = graph.emit("colors-changed", fields);
    expect(observer).toHaveBeenCalledWith(event);
    expect(Object.getPrototypeOf(event)).not.toBe(prototypeField);
    expect(Object.getOwnPropertyDescriptor(event, "__proto__")).toBeUndefined();
    expect(event.target).toBe(graph);
    expect(event.currentTarget).toBeNull();
    expect(event.defaultPrevented).toBe(false);
  } finally {
    graph.unmount();
  }
});

test("a camera proposal and its controls are delivered on one event with the graph as recipient", () => {
  const graph = new Graph({});
  const before = graph.$camera.peek();
  const seen: unknown[] = [];
  let late: (() => void) | undefined;
  graph.on(
    "camera-change",
    ({ x, target, currentTarget, preventDefault }) => {
      seen.push(x, target === graph, currentTarget === graph);
      preventDefault();
    },
    { once: true }
  );
  graph.on("camera-change", (event) => {
    seen.push(event.defaultPrevented);
    late = () => {
      event.preventDefault();
      seen.push(event.currentTarget, event.defaultPrevented);
    };
  });
  graph.cameraService.move(19, 0);
  expect(graph.$camera.peek()).toBe(before);
  graph.cameraService.move(25, 0);
  expect(graph.$camera.peek().x).toBe(before.x + 25);
  late?.();
  expect(seen).toEqual([before.x + 19, true, true, true, false, null, false]);
  graph.unmount();
});

describe("camera press default", () => {
  let graph: Graph;
  beforeEach(() => {
    graph = new Graph(
      {
        settings: { input: { dragThreshold: 0 } },
      },
      pointerRoot()
    );
    graph.start();
    globalScheduler.performUpdate();
    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
  });
  afterEach(() => graph.unmount());

  const pan = () => {
    pointer(graph, "pointerdown", { clientX: 100, clientY: 100 });
    pointer(graph, "pointermove", { clientX: 150, clientY: 130, buttons: 1 });
    pointer(graph, "pointerup", { clientX: 150, clientY: 130 });
  };

  it("pans independently of press propagation", () => {
    graph.on("press", (press) => press.stopPropagation(), { capture: true });
    const bubble = jest.fn();
    graph.on("press", bubble);
    pan();
    expect(bubble).not.toHaveBeenCalled();
    expect(graph.cameraService.getCameraState()).toMatchObject({ x: 50, y: 30 });
  });

  it("lets a listener registered after the camera prevent the pan", () => {
    const remove = graph.on("press", (press) => press.preventDefault());
    pan();
    expect(graph.cameraService.getCameraState()).toMatchObject({ x: 0, y: 0 });
    remove();
    pan();
    expect(graph.cameraService.getCameraState()).toMatchObject({ x: 50, y: 30 });
  });
});
