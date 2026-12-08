import { Graph } from "../../../graph";

describe("GraphScene.animate", () => {
  const view = { x: 0, y: 0, width: 400, height: 300, scale: 1 };
  const bounds = { x: 20, y: 20, width: 10, height: 10 };
  let graph: Graph;
  let time: number;
  let preference: EventTarget & { matches: boolean };
  let originalMedia: PropertyDescriptor | undefined;
  let hidden: boolean;

  beforeEach(() => {
    time = 0;
    hidden = false;
    jest.spyOn(performance, "now").mockImplementation(() => time);
    jest.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    preference = Object.assign(new EventTarget(), { matches: false });
    originalMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => (query.includes("prefers-reduced-motion") ? preference : undefined),
    });
    const root = document.createElement("div");
    Object.defineProperties(root, {
      clientWidth: { value: view.width },
      clientHeight: { value: view.height },
    });
    graph = new Graph({}, root);
    graph.start();
    graph.cameraService.set(view);
    graph.scheduler.performUpdate();
  });

  afterEach(() => {
    graph.unmount();
    jest.restoreAllMocks();
    if (originalMedia) Object.defineProperty(window, "matchMedia", originalMedia);
    else Reflect.deleteProperty(window, "matchMedia");
  });

  function frame(ms: number): void {
    time += ms;
    graph.scheduler.performUpdate();
  }

  function reduce(on: boolean): void {
    preference.matches = on;
    preference.dispatchEvent(new Event("change"));
  }

  function hide(on: boolean): void {
    hidden = on;
    document.dispatchEvent(new Event("visibilitychange"));
  }

  it("ticks on idle graph frames without writing a signal or scheduling its own frame", () => {
    const nextFrame = jest.spyOn(window, "requestAnimationFrame");
    const tick = jest.fn();
    const stop = graph.scene.animate(tick);
    frame(100);
    frame(50);
    frame(25);
    expect(tick.mock.calls.map(([dt]) => Math.round(dt * 1000))).toEqual([100, 50, 25]);
    expect(nextFrame).not.toHaveBeenCalled();
    stop();
    frame(1000);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it.each(["motion preference", "hidden page", "outside the camera", "stopped graph"])(
    "excludes paused time and releases the frame listener for a %s",
    (reason) => {
      const tick = jest.fn();
      const register = graph.scene.onFrameEnd.bind(graph.scene);
      const removed = jest.fn();
      jest.spyOn(graph.scene, "onFrameEnd").mockImplementationOnce((listener) => {
        const off = register(listener);
        return () => {
          removed();
          off();
        };
      });
      const stop = graph.scene.animate(tick, { bounds });
      frame(100);
      expect(tick).toHaveBeenCalledTimes(1);
      const gate = (on: boolean): void => {
        if (reason === "motion preference") reduce(on);
        else if (reason === "hidden page") hide(on);
        else if (reason === "outside the camera") graph.cameraService.set({ x: on ? 10000 : 0 });
        else if (on) graph.stop();
        else graph.start();
      };
      gate(true);
      expect(removed).toHaveBeenCalledTimes(1);
      frame(5000);
      expect(tick).toHaveBeenCalledTimes(1);
      gate(false);
      frame(100);
      expect(tick).toHaveBeenCalledTimes(2);
      expect(tick.mock.calls[1][0]).toBeCloseTo(0.1);
      stop();
    }
  );

  it("reports shader transitions across zoom and pause without subscribing to frames", () => {
    const onPlaybackChange = jest.fn();
    const registrations = jest.spyOn(graph.scene, "onFrameEnd");
    const stop = graph.scene.animate({ onPlaybackChange }, { bounds, minScale: 0.1 });
    expect(onPlaybackChange.mock.calls).toEqual([["playing"]]);
    frame(10);
    frame(10);
    graph.cameraService.set({ x: 1 });
    expect(onPlaybackChange.mock.calls).toEqual([["playing"]]);
    reduce(true);
    graph.cameraService.set({ scale: 0.01 });
    graph.cameraService.set({ scale: 1 });
    reduce(false);
    expect(onPlaybackChange.mock.calls).toEqual([
      ["playing"],
      ["paused"],
      ["below-min-scale"],
      ["paused"],
      ["playing"],
    ]);
    stop();
    reduce(true);
    expect(onPlaybackChange).toHaveBeenCalledTimes(5);
    expect(registrations).not.toHaveBeenCalled();
  });

  it("releases playback observers when the graph unmounts", () => {
    const onPlaybackChange = jest.fn();
    graph.scene.animate({ onPlaybackChange });
    graph.unmount();
    onPlaybackChange.mockClear();
    reduce(true);
    reduce(false);
    graph.cameraService.set({ x: 100 });
    expect(onPlaybackChange).not.toHaveBeenCalled();
  });
});
