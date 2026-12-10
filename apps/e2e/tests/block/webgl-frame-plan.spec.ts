import { expect, test } from "@playwright/test";

import { GraphPageObject } from "../../page-objects/GraphPageObject";

test("keeps an idle WebGL frame and repaints on an explicit request", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => graph.getSceneRenderer()).toBe("webgl");
  await page.evaluate(() => {
    const { scene, cameraService } = window.graph;
    cameraService.set({ x: 0, y: 0, scale: 1 });
    scene.store.add({
      id: "red",
      x: 0,
      y: 0,
      bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      zIndex: 0,
      primitives: [{ kind: "rect", x: 0, y: 0, width: 100, height: 100, fill: "#f00" }],
    });
  });
  await graph.waitForFrames(3);
  const observed = await page.evaluate(() => {
    const { scene, scheduler } = window.graph;
    const backend = scene.layer.getBackend()!;
    const probe = backend as typeof backend & { framePlan: object; executor: { execute(...args: unknown[]): void } };
    const plan = probe.framePlan;
    const execute = probe.executor.execute;
    let executions = 0;
    probe.executor.execute = function (...args): void {
      executions++;
      execute.apply(this, args);
    };
    const gl = backend.canvas.getContext("webgl2")!;
    let calls = 0;
    let instances = 0;
    const flat = gl.drawArrays;
    gl.drawArrays = function (...args): void {
      calls++;
      flat.apply(this, args);
    };
    const draw = gl.drawArraysInstanced;
    gl.drawArraysInstanced = function (...args): void {
      calls++;
      instances += args[3];
      draw.apply(this, args);
    };
    try {
      scheduler.performUpdate();
      const idleCalls = calls;
      const idleExecutions = executions;
      const samePlan = plan === probe.framePlan;
      calls = instances = 0;
      scene.layer.performRender();
      scheduler.performUpdate();
      const color = new Uint8Array(4);
      gl.readPixels(10, gl.drawingBufferHeight - 10, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color);
      return {
        idleCalls,
        idleExecutions,
        samePlan,
        executions,
        requestedCalls: calls,
        instances,
        color: [...color],
        plan: backend.debugFramePlan?.(),
      };
    } finally {
      gl.drawArraysInstanced = draw;
      gl.drawArrays = flat;
      probe.executor.execute = execute;
    }
  });
  expect(observed.color).toEqual([255, 0, 0, 255]);
  expect(observed.requestedCalls).toBeGreaterThan(0);
  expect(observed.idleCalls).toBe(0);
  expect(observed.idleExecutions).toBe(0);
  expect(observed.samePlan).toBe(true);
  expect(observed.executions).toBe(1);
  expect(observed.plan?.drawCalls).toBe(observed.requestedCalls);
  expect(observed.plan?.instances).toBe(observed.instances);
  expect(observed.plan?.commands.map(({ op }) => op)).toEqual([
    "scene",
    "cover",
    "instances",
    "uncover",
    "alpha",
    "end",
    "submit",
  ]);
});

test("keeps the submitted plan and draws the current batches after a submission failure", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => graph.getSceneRenderer()).toBe("webgl");
  const result = await page.evaluate(() => {
    const { scene, cameraService } = window.graph;
    const backend = scene.layer.getBackend()!;
    const gl = backend.canvas.getContext("webgl2")!;
    const frame = { ...cameraService.getCameraState(), x: 0, y: 0, scale: 1, dpr: 1, time: 0, dimColor: "#888" };
    backend.draw(frame);
    const submitted = backend.debugFramePlan!();
    scene.store.add({
      id: "box",
      x: 0,
      y: 0,
      zIndex: 0,
      bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      primitives: [{ kind: "rect", x: 0, y: 0, width: 100, height: 100, fill: "#f00" }],
    });
    backend.replay(scene.store);

    const { device } = backend as typeof backend & { device: { submit(): void } };
    const submit = device.submit;
    const failure = new Error("test submission failure");
    device.submit = () => {
      throw failure;
    };
    let failed = false;
    try {
      backend.draw(frame);
    } catch (error) {
      if (error !== failure) throw error;
      failed = true;
    } finally {
      device.submit = submit;
    }
    const afterFailure = backend.debugFramePlan!();
    scene.store.update("box", {
      primitives: [{ kind: "rect", x: 0, y: 0, width: 100, height: 100, fill: "rgba(0,0,255,0.5)" }],
    });
    backend.replay(scene.store);
    backend.draw(frame);
    const pixel = new Uint8Array(4);
    gl.readPixels(10, gl.drawingBufferHeight - 10, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return { failed, submitted, afterFailure, afterRetry: backend.debugFramePlan!(), pixel: [...pixel] };
  });
  expect(result.failed).toBe(true);
  expect.soft(result.afterFailure).toEqual(result.submitted);
  expect(result.afterRetry.instances).toBeGreaterThan(result.submitted.instances);
  expect(result.pixel[0]).toBe(0);
  expect(result.pixel[2]).toBeGreaterThan(100);
  expect(result.pixel[3]).toBeCloseTo(128, -1);
});
