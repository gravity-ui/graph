import { expect, test } from "@playwright/test";

import type { TScenePrimitive } from "@gravity-ui/graph";

import { GraphPageObject } from "../../page-objects/GraphPageObject";

import recordedDraws from "./translucent-draw-order.json";

// Captured on e1e0aa5a5 before splitting the translucent order builder.
for (const fixture of ["shapes, glyphs and resident paths", "stock paths"] as const) {
  test(`submits overlapping ${fixture} in painter order`, async ({ page }) => {
    const graph = new GraphPageObject(page);
    await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
    test.skip(
      !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
      "WebGL2 unavailable"
    );
    await expect.poll(() => graph.getSceneRenderer()).toBe("webgl");
    const result = await page.evaluate((fixture) => {
      const { scene, cameraService, scheduler } = window.graph;
      const backend = scene.layer.getBackend()!;
      const gl = backend.canvas.getContext("webgl2")!;
      const render = (): void => {
        scene.layer.performRender();
        scheduler.performUpdate();
      };
      const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
      cameraService.set({ x: 0, y: 0, scale: 1 });
      const red = "rgba(255,0,0,0.5)",
        blue = "rgba(0,0,255,0.5)";
      const rect = (fill: string): TScenePrimitive => ({ kind: "rect", x: 0, y: 0, width: 100, height: 100, fill });
      const glyph = (color: string): TScenePrimitive => ({
        kind: "text",
        text: "II",
        x: 16,
        y: 30,
        width: 80,
        size: 32,
        lineHeight: 32,
        family: "sans-serif",
        color,
      });
      const path = (color: string, curve = false): TScenePrimitive => ({
        kind: "path",
        segments: new Float32Array(
          curve ? [0, 40, 25, 16, 75, 64, 100, 40] : window.GraphModule.lineSegment({ x: 0, y: 40 }, { x: 100, y: 40 })
        ),
        stroke: { color, width: 12 },
      });
      const add = (id: string, zIndex: number, primitives: TScenePrimitive[]): void => {
        scene.store.add({ id, zIndex, x: 0, y: 0, bounds, primitives });
      };
      if (fixture === "stock paths") {
        // Sixteen pairs reach the stock program's 32-draw batching threshold.
        for (let i = 0; i < 32; i++) add(String(i), 0, [path(i % 2 ? blue : red, Boolean(i % 2))]);
      } else {
        add("0", 0, [rect(red), glyph(red), path(red)]);
        add("1", 1, [glyph(blue), path(blue), rect(blue)]);
      }
      render();

      if (scene.$renderer.value !== "webgl") throw new Error("Scene fell back during fixture setup");
      type Batch = {
        model: { id: string; vertexArray: { handle: WebGLVertexArrayObject } };
        pointedAt: number;
        pathRecords?: { ids: { data: Float32Array } };
        ids?: { data: Float32Array };
      };
      const probe = backend as unknown as { allBatches(): Iterable<Batch>; stockDraw?: Batch };
      // Observe WebGL submissions after culling and path gathering. The bound VAO identifies their source.
      const frames: string[][] = [];
      const topColors: string[] = [];
      const draw = gl.drawArraysInstanced;
      gl.drawArraysInstanced = function (mode, firstVertex, vertices, count): void {
        const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
        const batch = [...probe.allBatches(), probe.stockDraw].find((item) => item?.model.vertexArray.handle === vao);
        if (!batch) throw new Error("Unrecognized instanced draw");
        const addresses = (batch.pathRecords?.ids ?? batch.ids)?.data;
        const first = batch.pointedAt;
        const records = addresses ? ` [${addresses.subarray(first, first + count).join(",")}]` : "";
        frames[frames.length - 1].push(`${batch.model.id} @${first} x${count}${records}`);
        return draw.call(this, mode, firstVertex, vertices, count);
      };
      try {
        for (const raised of [false, true]) {
          if (raised) scene.store.update("0", { zIndex: 100 });
          frames.push([]);
          render();
          const pixel = new Uint8Array(4);
          const dpr = gl.drawingBufferWidth / cameraService.getCameraState().width;
          gl.readPixels(
            Math.floor(50 * dpr),
            gl.drawingBufferHeight - 1 - Math.floor(40 * dpr),
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixel
          );
          topColors.push(pixel[0] > pixel[2] ? "red" : pixel[2] > pixel[0] ? "blue" : "neither");
        }
      } finally {
        gl.drawArraysInstanced = draw;
      }
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error(`WebGL error ${error}`);
      return { frames, topColors };
    }, fixture);
    expect(result.frames).toEqual(recordedDraws[fixture]);
    expect(result.topColors).toEqual(["blue", "red"]);
  });
}
