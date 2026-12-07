import { test, expect } from "@playwright/test";
import { GraphPageObject } from "../page-objects/GraphPageObject";

for (const deviceScaleFactor of [1, 2]) {
  test.describe(`Fractional pointer pan at DPR ${deviceScaleFactor}`, () => {
    test.use({ deviceScaleFactor });

    test("preserves all 17 quarter-pixel positions and retraces them without drift", async ({ page }) => {
      const graph = new GraphPageObject(page);
      await graph.initialize({
        settings: { input: { dragThreshold: 5 } },
      });
      const initialX = await graph.evaluate((g) => g.$camera.peek().x);
      await page.mouse.move(150, 100);
      await page.mouse.down();
      const forward = Array.from({ length: 17 }, (_, index) => 166 + index / 4);
      const path = [...forward, ...forward.slice(0, -1).reverse(), 150];
      const positions: number[] = [];
      for (const x of path) {
        await page.mouse.move(x, 100);
        await graph.waitForFrames(1);
        positions.push(await graph.evaluate((g) => g.$camera.peek().x));
      }
      await page.mouse.up();
      expect(positions).toEqual(path.map((x) => initialX + (x - 150)));
    });
  });
}

test.describe("Camera Control", () => {
  let graphPO: GraphPageObject;

  test.beforeEach(async ({ page }) => {
    graphPO = new GraphPageObject(page);

    // Initialize graph with test blocks and camera settings
    await graphPO.initialize({
      blocks: [
        {
          id: "block-1",
          is: "Block",
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          name: "Block 1",
          anchors: [],
        },
        {
          id: "block-2",
          is: "Block",
          x: 400,
          y: 200,
          width: 200,
          height: 100,
          name: "Block 2",
          anchors: [],
        },
      ],
      connections: [],
    });
  });

  for (const button of ["left", "middle"] as const) {
    test(`disabling navigation during a ${button} pan stops camera movement`, async ({ page }) => {
      const camera = graphPO.camera();
      const initial = await camera.getState();
      await page.mouse.move(80, 80);
      await page.mouse.down({ button });
      await page.mouse.move(110, 90);
      const panned = await camera.getState();
      expect(panned.x).toBe(initial.x + 30);
      await graphPO.evaluate((g) => g.updateSettings({ camera: { navigation: false } }));
      await page.mouse.move(170, 90);
      await page.mouse.up({ button });
      expect(await camera.getState()).toEqual(panned);
      await page.mouse.down({ button });
      await page.mouse.move(210, 95);
      await page.mouse.up({ button });
      expect(await camera.getState()).toEqual(panned);
      await graphPO.evaluate((g) => g.cameraService.move(19, 10));
      expect(await camera.getState()).toMatchObject({ x: panned.x + 19, y: panned.y + 10 });
      await camera.zoomToScale(0.5);
      expect((await camera.getState()).scale).toBe(0.5);
    });
  }

  for (const owner of ["block", "claim"] as const) {
    test(`camera navigation controls edge auto-pan during a ${owner} drag`, async ({ page }) => {
      const camera = graphPO.camera();
      await graphPO.evaluate((g) => {
        g.cameraService.set({ x: 0, y: 0, scale: 1 });
        g.updateSettings({ camera: { navigation: false, autoPan: { threshold: 100, speed: 12 } } });
      });
      const log = await page.evaluateHandle((owner) => {
        const calls: string[] = [];
        const cameraSteps: number[] = [];
        let prev = window.graph.$camera.peek().x;
        window.graph.$camera.subscribe(({ x }) => {
          if (x !== prev) cameraSteps.push(x - prev);
          prev = x;
        });
        if (owner === "claim")
          window.graph.on("dragstart", (event) =>
            event.claim({
              owner: "edge tool",
              start: () => calls.push("start"),
              move: (_event, _world, cause) => calls.push(cause),
              end: () => calls.push("end"),
            })
          );
        return { calls, cameraSteps };
      }, owner);
      const rect = await camera.getBounds();
      const edgeX = rect.x + rect.width - 1;
      await page.mouse.move(rect.x + (owner === "block" ? 160 : 60), rect.y + 140);
      await page.mouse.down();
      await page.mouse.move(edgeX, rect.y + 140);
      await graphPO.waitForFrames(5);
      expect(await camera.getState()).toMatchObject({ x: 0, y: 0, scale: 1 });
      if (owner === "block") expect((await graphPO.block("block-1").getGeometry()).x).toBeGreaterThan(100);
      else expect((await log.jsonValue()).calls).toEqual(["start", "pointer"]);
      // This position lies outside the default 50 px threshold; no further input should be needed.
      await page.mouse.move(rect.x + rect.width - 75, rect.y + 140);
      await graphPO.evaluate((g) => g.updateSettings({ camera: { navigation: true } }));
      await expect.poll(async () => (await camera.getState()).x).toBeLessThan(0);
      const frozen = await graphPO.evaluate((g) => {
        g.updateSettings({ camera: { navigation: false } });
        return g.$camera.peek().x;
      });
      await graphPO.waitForFrames(4);
      expect((await camera.getState()).x).toBe(frozen);
      // Three pixels per frame at 75 px from an edge with a 100 px threshold and 12 px/frame speed.
      expect(new Set((await log.jsonValue()).cameraSteps)).toEqual(new Set([-3]));
      await page.mouse.up();
      if (owner === "claim") {
        const { calls } = await log.jsonValue();
        expect(calls).toContain("scene");
        expect(calls.at(-1)).toBe("end");
      }
    });
  }

  test("should zoom in with Ctrl+wheel and update camera scale", async () => {
    // Get camera COM
    const camera = graphPO.camera();

    // First zoom out to make room for zoom in
    await camera.emulateZoom(300); // Zoom out

    const initialCamera = await camera.getState();
    const initialScale = initialCamera.scale;

    // Now zoom in
    await camera.emulateZoom(-100); // Zoom in

    const newCamera = await camera.getState();

    // Scale should have increased
    expect(newCamera.scale).toBeGreaterThan(initialScale);
  });

  test("should zoom out with Ctrl+wheel and update camera scale", async () => {
    // Get camera COM
    const camera = graphPO.camera();

    // First zoom in to make room for zoom out
    await camera.emulateZoom(-300); // Zoom in

    const initialCamera = await camera.getState();
    const initialScale = initialCamera.scale;

    // Now zoom out
    await camera.emulateZoom(100); // Zoom out

    const newCamera = await camera.getState();

    // Scale should have decreased
    expect(newCamera.scale).toBeLessThan(initialScale);
  });

  test("should pan camera with mouse drag", async () => {
    // Get camera COM
    const camera = graphPO.camera();

    const initialCamera = await camera.getState();

    // Pan camera by dragging
    await camera.emulatePan(100, 50);

    const newCamera = await camera.getState();

    // Camera position should have changed
    expect(newCamera.x).not.toBe(initialCamera.x);
    expect(newCamera.y).not.toBe(initialCamera.y);
  });

  test("should maintain world coordinates after zoom", async () => {
    // Get block and camera COMs
    const block1 = graphPO.block("block-1");
    const camera = graphPO.camera();

    const initialGeometry = await block1.getGeometry();

    // Zoom in multiple times using helper
    for (let i = 0; i < 3; i++) {
      await camera.emulateZoom(-100);
    }

    // Zoom out back
    for (let i = 0; i < 3; i++) {
      await camera.emulateZoom(100);
    }

    const finalGeometry = await block1.getGeometry();

    // World coordinates should remain the same
    expect(finalGeometry.x).toBe(initialGeometry.x);
    expect(finalGeometry.y).toBe(initialGeometry.y);
    expect(finalGeometry.width).toBe(initialGeometry.width);
    expect(finalGeometry.height).toBe(initialGeometry.height);
  });

  test("should make equal zoom-in and zoom-out steps reversible", async () => {
    const camera = graphPO.camera();
    await camera.zoomToScale(0.5);

    const initialCamera = await camera.getState();

    await camera.emulateZoom(-100); // Zoom in
    const zoomedInCamera = await camera.getState();
    expect(zoomedInCamera.scale).toBeGreaterThan(initialCamera.scale);

    await camera.emulateZoom(100); // Zoom out by the same step
    const finalCamera = await camera.getState();

    expect(finalCamera.scale).toBeCloseTo(initialCamera.scale, 12);
  });

  test("should transform screen coordinates correctly after zoom", async () => {
    // Get block and camera COMs
    const block1 = graphPO.block("block-1");
    const camera = graphPO.camera();

    // First zoom out to have room for zoom in
    await camera.emulateZoom(300);

    const initialCamera = await camera.getState();
    const blockGeometry = await block1.getGeometry();

    // Zoom in
    await camera.emulateZoom(-100);

    const newCamera = await camera.getState();
    const sameBlockGeometry = await block1.getGeometry();

    // World coordinates should be unchanged
    expect(sameBlockGeometry.x).toBe(blockGeometry.x);
    expect(sameBlockGeometry.y).toBe(blockGeometry.y);

    // Scale should have changed
    expect(newCamera.scale).toBeGreaterThan(initialCamera.scale);
  });

  test("should pan camera and maintain block world positions", async () => {
    // Get block and camera COMs
    const block1 = graphPO.block("block-1");
    const camera = graphPO.camera();

    const initialGeometry = await block1.getGeometry();
    const initialCamera = await camera.getState();

    // Pan by dragging using helper
    await camera.emulatePan(150, 100);

    const newCamera = await camera.getState();
    const finalGeometry = await block1.getGeometry();

    // Camera position should have changed
    expect(newCamera.x).not.toBe(initialCamera.x);
    expect(newCamera.y).not.toBe(initialCamera.y);

    // But block world position should remain the same
    expect(finalGeometry.x).toBe(initialGeometry.x);
    expect(finalGeometry.y).toBe(initialGeometry.y);
  });
});
