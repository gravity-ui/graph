import type { TGraphColors, TGraphConstants, TGraphSettingsConfig } from "@gravity-ui/graph";

import {
  filterSupportedCSSChanges,
  mapCSSChangesToGraphColors,
  mapCSSChangesToGraphConstants,
  mapCSSChangesToGraphSettings,
  mapGraphColorsToCSSVariables,
  mapGraphConstantsToCSSVariables,
  mapGraphSettingsToCSSVariables,
} from "./mapping";

describe("CSS variable mapping", () => {
  const changes = [
    { name: "--graph-block-background", value: " rgb(1, 2, 3) " },
    { name: "--graph-connection-label-hover-text", value: "#fff" },
    { name: "--graph-block-width", value: "240px" },
    { name: "--graph-grid-size", value: "16.7" },
    { name: "--graph-camera-speed", value: "fast" },
    { name: "--graph-camera-step", value: "0.04" },
    { name: "--graph-camera-pan-speed", value: "2" },
    { name: "--unrelated", value: "red" },
  ];

  it("maps color variables to a nested colors patch", () => {
    expect(mapCSSChangesToGraphColors(changes)).toEqual({
      block: { background: "rgb(1, 2, 3)" },
      connectionLabel: { hoverText: "#fff" },
    });
  });

  it("maps numeric variables to a constants patch with float and int conversion", () => {
    expect(mapCSSChangesToGraphConstants(changes)).toEqual({
      block: { WIDTH: 240 },
      system: { GRID_SIZE: 16 },
    });
  });

  it("maps the existing camera variables to wheel settings and exports the same names", () => {
    expect(mapCSSChangesToGraphSettings(changes)).toEqual({
      camera: { wheel: { zoomSpeed: 0, zoomStep: 0.04, panSpeed: 2 } },
    });
    const settings = {
      camera: { wheel: { zoomSpeed: 3, zoomStep: 0.02, panSpeed: 1 } },
    } as TGraphSettingsConfig;
    expect(mapGraphSettingsToCSSVariables(settings)).toEqual({
      "--graph-camera-speed": "3",
      "--graph-camera-step": "0.02",
      "--graph-camera-pan-speed": "1",
    });
  });

  it("keeps only supported variables", () => {
    expect(filterSupportedCSSChanges(changes).map((change) => change.name)).not.toContain("--unrelated");
    expect(filterSupportedCSSChanges(changes)).toHaveLength(changes.length - 1);
  });

  it("uses the numeric fallback for overflowing CSS wheel speeds", () => {
    expect(mapCSSChangesToGraphSettings([{ name: "--graph-camera-pan-speed", value: "1e309" }])).toEqual({
      camera: { wheel: { panSpeed: 0 } },
    });
  });

  it("exports graph state as CSS variables", () => {
    const colors = { block: { background: "#111" }, canvas: { dots: "#222" } } as unknown as TGraphColors;
    const constants = { block: { WIDTH: 200 }, system: { GRID_SIZE: 20 } } as unknown as TGraphConstants;

    expect(mapGraphColorsToCSSVariables(colors)).toEqual({
      "--graph-block-background": "#111",
      "--graph-canvas-dots": "#222",
    });
    expect(mapGraphConstantsToCSSVariables(constants)).toEqual({
      "--graph-block-width": "200",
      "--graph-grid-size": "20",
    });
  });
});
