import { Block } from "../../components/canvas/blocks/Block";
import { Graph } from "../../graph";
import { Component } from "../../lib/Component";
import { DefaultSettings, ECanDrag, GraphEditorSettings } from "../settings";

describe("Settings store", () => {
  let graph: Graph;
  let store: GraphEditorSettings;
  beforeEach(() => {
    graph = new Graph({});
    store = graph.rootStore.settings;
  });
  it("Should init with default settings", () => {
    expect(store.asConfig).toEqual(DefaultSettings);
    expect(Object.prototype.hasOwnProperty.call(store.asConfig, "background")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(store.asConfig, "connection")).toBe(true);
  });

  it("reads the default and the updated setting by key", () => {
    expect(store.getConfigFlag("camera").navigation).toBe(true);
    store.setConfigFlag("camera", { navigation: false });
    expect(store.getConfigFlag("camera").navigation).toBe(false);
  });

  it("merges camera settings across constructor, updates and reset, including the resolver", () => {
    const resolveIntent = jest.fn();
    const configured = new Graph({
      settings: {
        camera: {
          wheel: { resolveIntent, panSpeed: 2 },
          autoPan: { speed: 3 },
          scaleMin: 0.2,
          scaleMax: 4,
        },
      },
    });
    configured.updateSettings({ camera: { navigation: false, wheel: { zoomSpeed: 3 }, autoPan: { threshold: 0 } } });
    const settings = configured.rootStore.settings;
    expect(settings.getConfigFlag("camera")).toMatchObject({
      navigation: false,
      wheel: { resolveIntent, panSpeed: 2, zoomSpeed: 3 },
      autoPan: { threshold: 0, speed: 3 },
    });
    configured.zoom({ scale: 10 });
    expect(configured.cameraService.getCameraScale()).toBe(4);
    configured.updateSettings({ camera: { scaleMax: 2 } });
    expect(configured.cameraService.getScaleRelativeDimensionsBySide(0, "width")).toBe(2);
    configured.zoom({ scale: 0.001 });
    expect(configured.cameraService.getCameraScale()).toBe(0.2);
    configured.resetSettings(["camera"]);
    expect(settings.getConfigFlag("camera")).toMatchObject({
      navigation: true,
      scaleMax: 4,
      wheel: { resolveIntent, panSpeed: 2, zoomSpeed: 1 },
      autoPan: { threshold: 50, speed: 3 },
    });
    configured.unmount();
  });

  it("merges partial input updates and restores constructor input settings", () => {
    const resolveDragClaimConflict = jest.fn(() => undefined);
    const configured = new Graph({
      settings: { input: { touchPolicy: "page", dragThreshold: 10, resolveDragClaimConflict } },
    });
    const settings = configured.rootStore.settings;

    configured.updateSettings({
      canDrag: ECanDrag.NONE,
      input: { dragThreshold: 0, resolveDragClaimConflict: undefined },
    });
    configured.api.setSetting("input", { retargetHoverOnCameraChange: false });
    expect(settings.asConfig.input).toMatchObject({
      touchPolicy: "page",
      dragThreshold: 0,
      retargetHoverOnCameraChange: false,
      resolveDragClaimConflict,
    });

    configured.resetSettings(["input"]);
    expect(settings.asConfig.input).toMatchObject({
      touchPolicy: "page",
      dragThreshold: 10,
      retargetHoverOnCameraChange: true,
      resolveDragClaimConflict,
    });
    expect(settings.getCanDrag("mouse")).toBe(ECanDrag.NONE);
    configured.unmount();
  });

  it.each([{ scaleMin: 0 }, { scaleMax: Infinity }, { scaleMin: 2 }])(
    "rejects invalid scale limits before changing any settings (%j)",
    (limits) => {
      expect(() => graph.updateSettings({ input: { dragThreshold: 20 }, camera: limits })).toThrow(RangeError);
      expect(store.asConfig).toEqual(DefaultSettings);
    }
  );

  it.each([
    { wheel: { panSpeed: Infinity } },
    { wheel: { zoomStep: NaN } },
    { wheel: { zoomSpeed: -Infinity } },
    { wheel: { pinchZoomSpeed: NaN } },
    { autoPan: { threshold: Infinity } },
    { autoPan: { speed: NaN } },
  ])("rejects a non-finite wheel or autopan setting atomically (%j)", (camera) => {
    expect(() => graph.updateSettings({ input: { dragThreshold: 20 }, camera })).toThrow(RangeError);
    expect(store.asConfig).toEqual(DefaultSettings);
  });

  it.each([ECanDrag.ALL, ECanDrag.ONLY_SELECTED, ECanDrag.NONE])("uses canDrag %s directly", (canDrag) => {
    store.setupSettings({ canDrag });
    expect(store.$canDrag.value).toBe(canDrag);
    expect(store.getCanDrag("touch")).toBe(canDrag);
  });

  it("allows a mouse or pen to drag directly and requires selection for touch by default", () => {
    expect(store.getCanDrag("mouse")).toBe(ECanDrag.ALL);
    expect(store.getCanDrag("pen")).toBe(ECanDrag.ALL);
    expect(store.getCanDrag("touch")).toBe(ECanDrag.ONLY_SELECTED);
  });

  it("resolves pointer overrides and falls back to the current default", () => {
    store.setupSettings({ canDrag: { default: ECanDrag.ALL, mouse: ECanDrag.NONE, touch: ECanDrag.ONLY_SELECTED } });
    expect(store.getCanDrag("mouse")).toBe(ECanDrag.NONE);
    expect(store.getCanDrag("touch")).toBe(ECanDrag.ONLY_SELECTED);
    expect(store.getCanDrag("pen")).toBe(ECanDrag.ALL);
    expect(store.getCanDrag("unknown")).toBe(ECanDrag.ALL);
    store.setupSettings({ canDrag: { default: ECanDrag.NONE, pen: ECanDrag.ALL } });
    expect(store.getCanDrag("pen")).toBe(ECanDrag.ALL);
    expect(store.getCanDrag("touch")).toBe(ECanDrag.NONE);
  });

  it("should enable tight Bezier bounds by default and allow disabling them", () => {
    expect(store.getConfigFlag("EXP_USE_TIGHT_BEZIER_BOUNDS")).toBe(true);

    store.setupSettings({ EXP_USE_TIGHT_BEZIER_BOUNDS: false });

    expect(store.getConfigFlag("EXP_USE_TIGHT_BEZIER_BOUNDS")).toBe(false);
  });

  it("ignores undefined patches, including callbacks, and preserves falsy values", () => {
    const resolveWheelIntent = jest.fn();
    const getCameraBlockScaleLevel = jest.fn();
    store.setupSettings({
      input: { dragThreshold: 0 },
      camera: { navigation: false, wheel: { resolveIntent: resolveWheelIntent } },
      getCameraBlockScaleLevel,
    });
    store.setupSettings({
      input: { dragThreshold: undefined },
      camera: { navigation: undefined, wheel: { resolveIntent: undefined } },
      getCameraBlockScaleLevel: undefined,
    });
    expect(store.asConfig.input.dragThreshold).toBe(0);
    expect(store.asConfig.camera.navigation).toBe(false);
    expect(store.asConfig.camera.wheel.resolveIntent).toBe(resolveWheelIntent);
    expect(store.asConfig.getCameraBlockScaleLevel).toBe(getCameraBlockScaleLevel);
  });

  it("notifies subscribers for single-setting updates without modifying defaults or other graphs", () => {
    const other = new Graph({});
    const updates = jest.fn();
    const unsubscribe = store.$settings.subscribe(updates);
    updates.mockClear();
    graph.api.setSetting("input", { dragThreshold: 0 });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(store.$dragThreshold.value).toBe(0);
    expect(other.rootStore.settings.asConfig.input.dragThreshold).toBe(DefaultSettings.input.dragThreshold);
    expect(DefaultSettings.input.dragThreshold).toBe(5);
    unsubscribe();
  });

  it("resets one setting or all settings to defaults, clearing optional overrides", () => {
    store.setupSettings({
      input: { dragThreshold: 0 },
      camera: { navigation: false },
      getCameraBlockScaleLevel: jest.fn(),
    });
    graph.resetSettings(["getCameraBlockScaleLevel"]);
    expect(store.asConfig.getCameraBlockScaleLevel).toBe(DefaultSettings.getCameraBlockScaleLevel);
    expect(store.asConfig.input.dragThreshold).toBe(0);
    graph.resetSettings();
    expect(store.asConfig).toEqual(DefaultSettings);
  });
  it("merges component registrations and resets custom optional overrides explicitly", () => {
    store.setupSettings({ blockComponents: { First: Block }, background: Component });
    store.setupSettings({ blockComponents: { First: undefined, Second: Block }, background: undefined });
    expect(store.$blockComponents.value).toEqual({ First: Block, Second: Block });
    expect(store.$background.value).toBe(Component);
    graph.resetSettings(["background"]);
    expect(store.$background.value).toBeUndefined();
    graph.resetSettings(["blockComponents"]);
    expect(store.$blockComponents.value).toEqual({});
  });
  it("resets multiple settings atomically and preserves other values", () => {
    store.setupSettings({
      canDrag: ECanDrag.ALL,
      input: { dragThreshold: 0 },
      background: Component,
      camera: { navigation: false },
    });
    const updates = jest.fn();
    const unsubscribe = store.$settings.subscribe(updates);
    updates.mockClear();
    graph.resetSettings(["input", "background", "canDrag", "input"]);
    expect(store.asConfig.canDrag).toEqual(DefaultSettings.canDrag);
    expect(store.asConfig.input.dragThreshold).toBe(DefaultSettings.input.dragThreshold);
    expect(store.asConfig.background).toBeUndefined();
    expect(store.asConfig.camera.navigation).toBe(false);
    expect(updates).toHaveBeenCalledTimes(1);
    const current = store.$settings.value;
    graph.resetSettings([]);
    expect(store.$settings.value).toBe(current);
    expect(updates).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
  it("restores constructor settings selectively and entirely after later setup calls", () => {
    const callback = jest.fn();
    const configured = new Graph({
      settings: {
        canDrag: ECanDrag.ALL,
        input: { dragThreshold: 10 },
        background: Component,
        getCameraBlockScaleLevel: callback,
      },
    });
    const settings = configured.rootStore.settings;
    const initial = settings.asConfig;
    configured.setupGraph({
      settings: { canDrag: ECanDrag.NONE, input: { dragThreshold: 20 }, getCameraBlockScaleLevel: jest.fn() },
    });
    configured.updateSettings({ camera: { navigation: false } });
    configured.resetSettings(["input", "getCameraBlockScaleLevel"]);
    expect(settings.asConfig.input.dragThreshold).toBe(10);
    expect(settings.asConfig.getCameraBlockScaleLevel).toBe(callback);
    expect(settings.asConfig.camera.navigation).toBe(false);
    expect(settings.asConfig.canDrag).toBe(ECanDrag.NONE);
    configured.resetSettings();
    expect(settings.asConfig).toEqual(initial);
    expect(settings.asConfig.background).toBe(Component);
  });

  it("keeps an independent initial snapshot through input mutation and repeated resets", () => {
    const blockComponents: Record<string, typeof Block> = { First: Block };
    const config = { input: { dragThreshold: 10 }, blockComponents };
    const configured = new Graph({ settings: config });
    const other = new Graph({
      settings: { input: { dragThreshold: 30 } },
    });
    config.input.dragThreshold = 99;
    delete config.blockComponents.First;
    configured.updateSettings({ input: { dragThreshold: 20 }, blockComponents: { Second: Block } });
    configured.resetSettings(["blockComponents"]);
    expect(configured.rootStore.settings.asConfig.blockComponents).toEqual({ First: Block });
    configured.updateSettings({ blockComponents: { Third: Block } });
    configured.resetSettings();
    expect(configured.rootStore.settings.asConfig.input.dragThreshold).toBe(10);
    expect(configured.rootStore.settings.asConfig.blockComponents).toEqual({ First: Block });
    other.resetSettings();
    expect(other.rootStore.settings.asConfig.input.dragThreshold).toBe(30);
    expect(DefaultSettings.input.dragThreshold).toBe(5);
  });
});

describe("renderer settings", () => {
  it("defaults to canvas and has no backend loader", () => {
    const graph = new Graph({});
    expect(graph.rootStore.settings.$renderer.value).toBe("canvas");
    expect(graph.rootStore.settings.$webglBackend.value).toBeUndefined();
    graph.unmount();
  });

  it("updates through updateSettings and resets to defaults", () => {
    const graph = new Graph({});
    const loader = (): Promise<never> => Promise.reject(new Error("unused"));
    graph.updateSettings({ renderer: "webgl", webglBackend: loader });
    expect(graph.rootStore.settings.$renderer.value).toBe("webgl");
    expect(graph.rootStore.settings.$webglBackend.value).toBe(loader);
    graph.resetSettings(["renderer"]);
    expect(graph.rootStore.settings.$renderer.value).toBe("canvas");
    graph.unmount();
  });
});
