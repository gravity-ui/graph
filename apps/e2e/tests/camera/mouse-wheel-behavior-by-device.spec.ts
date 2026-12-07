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
    expect(await graphPO.camera().getState()).toMatchObject({ scale: zoomed.scale, y: zoomed.y - 48 });
  });

  test("page pan uses the graph viewport on each axis after Shift remapping", async ({ page }) => {
    const root = page.locator("#root");
    await root.evaluate((element) => {
      element.style.width = "480px";
      element.style.height = "320px";
    });
    await expect.poll(() => graphPO.evaluate((graph) => graph.$camera.peek().width)).toBe(480);
    await root.dispatchEvent("wheel", { deltaMode: 2, deltaY: 1, shiftKey: true });
    expect(await graphPO.camera().getState()).toMatchObject({ x: -380, y: 100, scale: 1 });
    await root.dispatchEvent("wheel", { deltaMode: 2, deltaY: 1 });
    expect(await graphPO.camera().getState()).toMatchObject({ x: -380, y: -220, scale: 1 });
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
      graph.updateSettings({ input: { dragThreshold: 8 } });
      graph.setConstants({ block: { WIDTH: 220 } });
    });
    const root = page.locator("#root");
    await root.dispatchEvent("wheel", { deltaY: 5, ctrlKey: true });
    expect(await graphPO.camera().getState()).toMatchObject({ scale: 1, y: 95 });
    await root.dispatchEvent("wheel", { deltaY: 5, altKey: true });
    expect((await graphPO.camera().getState()).scale).toBeLessThan(1);
  });

  test("a resolver can pass the wheel through to the page and keep modifier zoom", async ({ page }) => {
    await graphPO.evaluate((graph) => {
      document.body.style.overflow = "auto";
      document.body.style.height = "200vh";
      graph.updateSettings({
        camera: {
          wheel: {
            resolveIntent: (event) =>
              event.ctrlKey ? window.GraphModule.EWheelIntent.Zoom : window.GraphModule.EWheelIntent.PassThrough,
          },
        },
      });
    });
    const root = page.locator("#root");
    await root.hover();
    const documentSamples = await page.evaluateHandle(() => {
      const samples: boolean[] = [];
      document.addEventListener("wheel", (event) => samples.push(event.defaultPrevented), { once: true });
      return samples;
    });
    await page.mouse.wheel(0, 70);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await documentSamples.jsonValue()).toEqual([false]);
    expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
    await root.dispatchEvent("wheel", { deltaY: 2, ctrlKey: true });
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

  for (const embedding of ["light DOM", "closed shadow"] as const) {
    test(`a nested graph in ${embedding} leaves native wheel to the page around the outer graph`, async ({ page }) => {
      const observed = await page.locator("#root").evaluateHandle((root, embedding) => {
        document.body.style.overflow = "auto";
        document.body.style.height = "200vh";
        const host = root.appendChild(document.createElement("div"));
        host.id = "nested-host";
        host.style.cssText = "position: absolute; top: 10px; left: 10px; width: 240px; height: 120px; z-index: 10";
        const parent = embedding === "closed shadow" ? host.attachShadow({ mode: "closed" }) : host;
        const inner = parent.appendChild(document.createElement("div"));
        inner.style.cssText = "width: 100%; height: 100%; position: relative";
        const graph = new window.GraphModule.Graph({ settings: { camera: { navigation: false } } }, inner);
        graph.start();
        const samples: boolean[] = [];
        document.addEventListener("wheel", (event) => samples.push(event.defaultPrevented));
        return { graph, inner, samples };
      }, embedding);
      const host = page.locator("#nested-host");
      for (const mode of ["disabled", "pass-through"] as const) {
        if (mode === "pass-through") {
          await observed.evaluate(({ graph }) =>
            graph.updateSettings({
              camera: { navigation: true, wheel: { resolveIntent: () => window.GraphModule.EWheelIntent.PassThrough } },
            })
          );
        }
        await host.hover();
        const before = await page.evaluate(() => window.scrollY);
        await page.mouse.wheel(0, 70);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
      }
      expect(await observed.evaluate(({ samples }) => samples)).toEqual([false, false]);
      expect(await page.evaluate(() => window.graph.$camera.peek())).toMatchObject({ x: 100, y: 100, scale: 1 });
      const redispatched = await observed.evaluate(({ inner }) => {
        const wheel = new WheelEvent("wheel", { deltaY: 10, composed: true, bubbles: true, cancelable: true });
        return [inner.dispatchEvent(wheel), document.getElementById("root")!.dispatchEvent(wheel)];
      });
      expect(redispatched).toEqual([true, false]);
    });
  }

  test("a horizontal scroller keeps horizontal and Shift+wheel input and leaves vertical pan to the graph", async ({
    page,
  }) => {
    await page.locator("#root").evaluate((root) => {
      const scroller = root.appendChild(document.createElement("div"));
      scroller.id = "horizontal-scroller";
      scroller.style.cssText =
        "position: absolute; top: 10px; left: 10px; z-index: 10; width: 160px; height: 80px; overflow-x: auto";
      scroller.appendChild(document.createElement("div")).style.cssText = "width: 1200px; height: 20px";
    });
    const scroller = page.locator("#horizontal-scroller");
    await scroller.hover();
    await page.mouse.wheel(60, 0);
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBe(60);
    const shiftAllowed = await scroller.evaluate((el) =>
      el.dispatchEvent(new WheelEvent("wheel", { deltaY: 60, shiftKey: true, cancelable: true, bubbles: true }))
    );
    expect(shiftAllowed).toBe(true);
    expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
    await page.mouse.wheel(0, 60);
    await expect.poll(() => graphPO.camera().getState()).toMatchObject({ x: 100, y: 40, scale: 1 });
  });

  for (const modifier of ["ctrlKey", "metaKey"] as const) {
    test(`wheel with ${modifier} zooms over ordinary scrolling content and respects native controls`, async ({
      page,
    }) => {
      const root = page.locator("#root");
      const nativeAllowed = await root.evaluate((element, modifier) => {
        const event = () => new WheelEvent("wheel", { deltaY: 2, [modifier]: true, bubbles: true, cancelable: true });
        return ["select", "textarea", "div"].map((tag) => {
          const child = element.appendChild(document.createElement(tag));
          if (tag === "div") child.addEventListener("wheel", (e) => e.stopPropagation());
          return child.dispatchEvent(event());
        });
      }, modifier);
      expect(nativeAllowed).toEqual([true, true, true]);
      expect(await graphPO.camera().getState()).toMatchObject({ x: 100, y: 100, scale: 1 });
      const allowed = await root.evaluate((element, modifier) => {
        const scroller = element.appendChild(document.createElement("div"));
        scroller.style.cssText = "height: 30px; overflow: auto";
        const child = scroller.appendChild(document.createElement("div"));
        child.style.height = "300px";
        return child.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 2, [modifier]: true, bubbles: true, cancelable: true })
        );
      }, modifier);
      expect(allowed).toBe(false);
      expect((await graphPO.camera().getState()).scale).toBeLessThan(1);
    });
  }

  test("the resolver controls custom zoom and modified pan over a vertical scroller", async ({ page }) => {
    const result = await page.locator("#root").evaluate((root) => {
      const scroller = root.appendChild(document.createElement("div"));
      scroller.style.cssText = "height: 30px; overflow: auto";
      const content = scroller.appendChild(document.createElement("div"));
      content.style.height = "300px";
      const graph = window.graph;
      const samples: number[] = [];
      graph.updateSettings({
        camera: {
          wheel: {
            resolveIntent: (event) => {
              samples.push(event.deltaY);
              return event.ctrlKey ? window.GraphModule.EWheelIntent.Pan : window.GraphModule.EWheelIntent.Zoom;
            },
          },
        },
      });
      const wheel = (target: Element, deltaY: number, ctrlKey = false) =>
        target.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey, bubbles: true, cancelable: true }));
      const selectAllowed = wheel(content.appendChild(document.createElement("select")), 1);
      const zoomAllowed = wheel(content, 2);
      const zoomed = graph.$camera.peek();
      const panAllowed = wheel(content, 5, true);
      const panned = graph.$camera.peek();
      return { samples, selectAllowed, zoomAllowed, panAllowed, zoomed, panned };
    });
    expect(result.samples).toEqual([2, 5]);
    expect(result.selectAllowed).toBe(true);
    expect(result.zoomAllowed).toBe(false);
    expect(result.zoomed.scale).toBeLessThan(1);
    expect(result.panAllowed).toBe(false);
    expect(result.panned).toMatchObject({ y: result.zoomed.y - 5, scale: result.zoomed.scale });
  });

  test("accumulates fractional pan deltas and returns to the start when reversed", async () => {
    const camera = graphPO.camera();

    for (let i = 0; i < 4; i++) await camera.wheel(-0.5, -0.25);
    expect(await camera.getState()).toMatchObject({ x: 102, y: 101 });

    for (let i = 0; i < 4; i++) await camera.wheel(0.5, 0.25);
    expect(await camera.getState()).toMatchObject({ x: 100, y: 100 });
  });
});
