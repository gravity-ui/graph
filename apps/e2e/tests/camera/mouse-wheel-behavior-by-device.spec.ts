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
        camera: { wheel: { resolveIntent: window.GraphModule.createWheelIntentResolver() } },
      })
    );
    await root.dispatchEvent("wheel", { deltaMode: 1, deltaY: 3 });
    const zoomed = await graphPO.camera().getState();
    expect(zoomed.scale).toBeLessThan(1);

    await graphPO.evaluate((graph) =>
      graph.updateSettings({
        camera: {
          wheel: { resolveIntent: window.GraphModule.createWheelIntentResolver({ mouseWheelBehavior: "scroll" }) },
        },
      })
    );
    await root.dispatchEvent("wheel", { deltaMode: 1, deltaY: 3 });
    expect(await graphPO.camera().getState()).toMatchObject({ scale: zoomed.scale, y: zoomed.y - 3 });
  });

  test("a custom wheel policy survives unrelated graph updates", async ({ page }) => {
    await graphPO.evaluate((graph) => {
      graph.updateSettings({
        camera: {
          wheel: {
            resolveIntent: (event) =>
              event.altKey ? window.GraphModule.EWheelIntent.Zoom : window.GraphModule.EWheelIntent.Pan,
          },
        },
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

  test("disabled camera navigation leaves wheel and Ctrl+wheel to the browser", async ({ page }) => {
    await graphPO.evaluate((graph) => graph.updateSettings({ camera: { navigation: false } }));
    const consumed = await page.locator("#root").evaluate((root) =>
      [false, true].map((ctrlKey) => {
        const event = new WheelEvent("wheel", { deltaY: 20, ctrlKey, bubbles: true, cancelable: true });
        root.dispatchEvent(event);
        return event.defaultPrevented;
      })
    );
    expect(consumed).toEqual([false, false]);
    expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
  });

  test("wheel input uses the configured pan, zoom and pinch speeds", async ({ page }) => {
    await graphPO.evaluate((graph) =>
      graph.updateSettings({
        camera: {
          wheel: {
            panSpeed: 2,
            zoomSpeed: 3,
            zoomStep: 0.01,
            pinchZoomSpeed: 4,
            resolveIntent: (event) =>
              event.altKey || event.ctrlKey
                ? window.GraphModule.EWheelIntent.Zoom
                : window.GraphModule.EWheelIntent.Pan,
          },
        },
      })
    );
    const root = page.locator("#root");
    await root.dispatchEvent("wheel", { deltaX: 2, deltaY: 5 });
    expect(await graphPO.camera().getState()).toMatchObject({ x: 96, y: 90, scale: 1 });
    await root.dispatchEvent("wheel", { deltaY: 1, altKey: true });
    expect((await graphPO.camera().getState()).scale).toBeCloseTo(Math.exp(-0.03), 10);
    await root.dispatchEvent("wheel", { deltaY: 1, ctrlKey: true });
    expect((await graphPO.camera().getState()).scale).toBeCloseTo(Math.exp(-0.15), 10);
  });

  test("a child's wheel veto leaves the camera still and the event visible to its ancestors", async ({ page }) => {
    const bubbled = await page.locator("#root").evaluate((root) => {
      const child = root.appendChild(document.createElement("div"));
      child.addEventListener("wheel", (event) => event.preventDefault());
      let reachedDocument = false;
      document.addEventListener(
        "wheel",
        () => {
          reachedDocument = true;
        },
        { once: true }
      );
      child.dispatchEvent(new WheelEvent("wheel", { deltaY: 30, bubbles: true, cancelable: true }));
      return reachedDocument;
    });
    expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
    expect(bubbled).toBe(true);
  });

  test("zoom leaves a horizontal-only wheel sample available to the browser", async ({ page }) => {
    const allowed = await page
      .locator("#root")
      .evaluate((root) => root.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaX: 20, cancelable: true })));
    expect(allowed).toBe(true);
    expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
  });

  for (const tag of ["textarea", "div"] as const) {
    test(`a nested ${tag} scrolls natively under the wheel`, async ({ page }) => {
      await page.locator("#root").evaluate((root, tag) => {
        const host = root.appendChild(document.createElement("div"));
        host.style.cssText = "position: absolute; top: 10px; left: 10px; z-index: 10";
        const scroller = host.attachShadow({ mode: "open" }).appendChild(document.createElement(tag));
        scroller.id = "wheel-scroller";
        scroller.style.cssText = "width: 180px; height: 80px; overflow: auto";
        if (scroller instanceof HTMLTextAreaElement) scroller.value = "scroll me\n".repeat(80);
        else scroller.appendChild(document.createElement("div")).style.height = "1200px";
      }, tag);
      const scroller = page.locator("#wheel-scroller");
      await scroller.hover();
      await page.mouse.wheel(0, 70);
      await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
    });
  }

  test("accumulates fractional pan deltas and returns to the start when reversed", async () => {
    const camera = graphPO.camera();

    for (let i = 0; i < 4; i++) await camera.wheel(-0.5, -0.25);
    expect(await camera.getState()).toMatchObject({ x: 102, y: 101 });

    for (let i = 0; i < 4; i++) await camera.wheel(0.5, 0.25);
    expect(await camera.getState()).toMatchObject({ x: 100, y: 100 });
  });
});
