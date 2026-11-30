import { test, expect } from "@playwright/test";
import { GraphPageObject } from "../../page-objects/GraphPageObject";

const BLOCK = {
  id: "block-1",
  is: "Block" as const,
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  name: "Block 1",
  anchors: [],
};

test.describe("Wheel navigation", () => {
  let graphPO: GraphPageObject;

  test.beforeEach(async ({ page }) => {
    graphPO = new GraphPageObject(page);
    await graphPO.initialize({ blocks: [BLOCK], connections: [] });
    await graphPO.evaluate((graph) => graph.cameraService.set({ x: 100, y: 100, scale: 1 }));
  });

  test("a vertical swipe keeps panning after a delayed wheel event", async ({ page }) => {
    const root = page.locator("#root");
    await root.dispatchEvent("wheel", { deltaY: 13 });
    const first = await graphPO.camera().getState();
    expect(first).toMatchObject({ scale: 1, y: 87 });

    // A busy renderer can deliver the next wheel sample past the heuristic's 38 ms window.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 80)));
    await root.dispatchEvent("wheel", { deltaY: 100 });
    expect(await graphPO.camera().getState()).toMatchObject({ scale: 1, y: -13 });
  });

  for (const modifier of ["ctrlKey", "metaKey"] as const) {
    test(`wheel with ${modifier} zooms and releasing it resumes panning`, async ({ page }) => {
      const root = page.locator("#root");
      await root.dispatchEvent("wheel", { deltaY: 3, deltaMode: 1, [modifier]: true });
      const zoomed = await graphPO.camera().getState();
      expect(zoomed.scale).toBeLessThan(1);
      await root.dispatchEvent("wheel", { deltaY: 3, deltaMode: 1 });
      const panned = await graphPO.camera().getState();
      expect(panned.scale).toBe(zoomed.scale);
      expect(panned.y).toBeLessThan(zoomed.y);
    });
  }

  test("the optional resolver owns the mouse wheel behavior", async ({ page }) => {
    const root = page.locator("#root");
    await graphPO.evaluate((graph) =>
      graph.updateSettings({
        resolveWheelIntent: window.GraphModule.createWheelIntentResolver(),
      })
    );
    await root.dispatchEvent("wheel", { deltaMode: 1, deltaY: 3 });
    const zoomed = await graphPO.camera().getState();
    expect(zoomed.scale).toBeLessThan(1);

    await graphPO.evaluate((graph) =>
      graph.updateSettings({
        resolveWheelIntent: window.GraphModule.createWheelIntentResolver({ mouseWheelBehavior: "scroll" }),
      })
    );
    await root.dispatchEvent("wheel", { deltaMode: 1, deltaY: 3 });
    expect(await graphPO.camera().getState()).toMatchObject({ scale: zoomed.scale, y: zoomed.y - 3 });
  });

  test("a custom wheel policy survives unrelated graph updates", async ({ page }) => {
    await graphPO.evaluate((graph) => {
      graph.updateSettings({
        resolveWheelIntent: (event) =>
          event.altKey ? window.GraphModule.EWheelIntent.Zoom : window.GraphModule.EWheelIntent.Pan,
      });
      graph.updateSettings({ dragThreshold: 8 });
      graph.setConstants({ block: { WIDTH: 220 } });
    });
    const root = page.locator("#root");
    await root.dispatchEvent("wheel", { deltaY: 5, ctrlKey: true });
    expect(await graphPO.camera().getState()).toMatchObject({ scale: 1, y: 95 });
    await root.dispatchEvent("wheel", { deltaY: 5, altKey: true });
    expect((await graphPO.camera().getState()).scale).toBeLessThan(1);
  });

  test("accumulates fractional pan deltas and returns to the start when reversed", async () => {
    const camera = graphPO.camera();

    for (let i = 0; i < 4; i++) await camera.wheel(-0.5, -0.25);
    expect(await camera.getState()).toMatchObject({ x: 102, y: 101 });

    for (let i = 0; i < 4; i++) await camera.wheel(0.5, 0.25);
    expect(await camera.getState()).toMatchObject({ x: 100, y: 100 });
  });
});
