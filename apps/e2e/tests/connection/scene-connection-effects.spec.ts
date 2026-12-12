import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { TMultipointConnection } from "@gravity-ui/graph";

import { GraphPageObject } from "../../page-objects/GraphPageObject";

type TEffectTestWindow = Window & {
  sceneEffectTest: { setFirstTint(tint: readonly number[]): void; toggleFirst(active: boolean): void };
};

async function linePixels(page: Page): Promise<number[][]> {
  const png = await page.screenshot({ clip: { x: 250, y: 100, width: 1, height: 121 }, scale: "css" });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    ctx.drawImage(image, 0, 0);
    return [0, 120].map((y) => Array.from(ctx.getImageData(0, y, 1, 1).data.slice(0, 3)));
  }, png.toString("base64"));
}

test("tagged effects on stock connections keep independent uniforms and a plain Canvas stroke", async ({ page }) => {
  const graph = new GraphPageObject(page);
  const blocks = [100, 220].flatMap((y, i) =>
    [50, 530].map((x, side) => ({
      id: `${i}-${side}`,
      is: "Block",
      name: "Stage",
      x,
      y: y - 20,
      width: 60,
      height: 40,
      anchors: [],
    }))
  );
  await graph.initialize({
    blocks,
    connections: [0, 1].map((i) => ({
      id: `line-${i}`,
      sourceBlockId: `${i}-0`,
      targetBlockId: `${i}-1`,
      styles: { background: "#0000ff", selectedBackground: "#ff00ff" },
    })),
    settings: { renderer: "canvas", useBezierConnections: false, showConnectionArrows: false },
  });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );

  await page.evaluate(() => {
    const { BlockConnection, defineSceneEffect, defineTag } = window.GraphModule;
    const { scene, cameraService } = window.graph;
    cameraService.set({ x: 0, y: 0, scale: 1 });
    const first = defineTag("first-tint");
    const second = defineTag("second-tint");
    const red = defineSceneEffect({
      kind: "path",
      fragment: `vec4 effect(PathFragment f, vec4 color) {
        return f.selected > 0.5 ? f.selectionColor : vec4(u_tint, color.a);
      }`,
      uniforms: { tint: { type: "vec3", value: [1, 0, 0] } },
    });
    const green = red.clone();
    green.uniforms.tint.value = [0, 1, 0];
    scene.styles.add([
      { target: BlockConnection, tags: [first], style: { parts: { line: { effect: red.use([]), width: 8 } } } },
      { target: BlockConnection, tags: [second], style: { parts: { line: { effect: green.use([]), width: 8 } } } },
    ]);
    scene.tags.set(first, { connection: ["line-0"] });
    scene.tags.set(second, { connection: ["line-1"] });
    (window as unknown as TEffectTestWindow).sceneEffectTest = {
      setFirstTint: (tint) => {
        red.uniforms.tint.value = tint;
      },
      toggleFirst: (active) => {
        if (active) scene.tags.set(first, { connection: ["line-0"] });
        else {
          scene.tags.clear(first);
          // Make the backend replace its style texture while the effect's path group is idle.
          for (let i = 0; i < 20; i++) scene.store.defineStyle({ parts: { line: { width: i } } });
        }
      },
    };
  });

  const blue = [0, 0, 255];
  const green = [0, 255, 0];
  await expect.poll(() => linePixels(page)).toEqual([blue, blue]);
  await graph.evaluate((each) => each.updateSettings({ renderer: "webgl" }));
  await expect.poll(() => linePixels(page)).toEqual([[255, 0, 0], green]);

  // A static effect's uniform changes without changing the graph, its camera, or the style row.
  await page.evaluate(() => (window as unknown as TEffectTestWindow).sceneEffectTest.setFirstTint([1, 1, 0]));
  await expect.poll(() => linePixels(page)).toEqual([[255, 255, 0], green]);
  await page.evaluate(() => (window as unknown as TEffectTestWindow).sceneEffectTest.toggleFirst(false));
  await expect.poll(() => linePixels(page)).toEqual([blue, green]);
  await page.evaluate(() => (window as unknown as TEffectTestWindow).sceneEffectTest.toggleFirst(true));
  await expect.poll(() => linePixels(page)).toEqual([[255, 255, 0], green]);
  await graph.evaluate((each) => each.api.selectConnections(["line-0"], true));
  await expect.poll(() => linePixels(page)).toEqual([[255, 0, 255], green]);
});

test("a stock arrow keeps its base paint while the shaft animates", async ({ page }) => {
  const graph = new GraphPageObject(page);
  const connection: TMultipointConnection = {
    id: "arrow",
    sourceBlockId: "end-0",
    targetBlockId: "end-1",
    styles: { background: "#16416a" },
    points: [
      { x: 110, y: 180 },
      { x: 500, y: 180 },
    ],
  };
  await graph.initialize({
    blocks: [50, 500].map((x, i) => ({ id: `end-${i}`, name: "Stage", is: "Block", x, y: 160, width: 60, height: 40 })),
    settings: { renderer: "webgl", showConnectionArrows: true },
  });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");
  await page.evaluate((connection) => {
    const { MultipointConnection, defineTag } = window.GraphModule;
    const graph = window.graph;
    graph.updateSettings({ connection: MultipointConnection });
    graph.api.addConnection(connection);
    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
    const tag = defineTag("effect-arrow");
    graph.scene.tags.add(tag, { connection: ["arrow"] });
    const paint = (preset: "gradient" | "dash") =>
      graph.scene.styles.add([
        {
          target: MultipointConnection,
          tags: [tag],
          style: {
            parts: {
              line: {
                effect:
                  preset === "gradient"
                    ? window.GraphModule.pathGradient.use({ from: "#0000ff", to: "#ff0000", speed: 0.5 })
                    : window.GraphModule.dashFlow.use({ pattern: [24, 16], speed: 40 }),
              },
            },
          },
        },
      ]);
    let remove = paint("gradient");
    Object.assign(window, {
      arrowPaint: (preset: "gradient" | "dash") => {
        remove();
        remove = paint(preset);
      },
    });
  }, connection);
  const draw = async (times: number[]) => {
    await graph.waitForFrames(3);
    return page.evaluate((times) => {
      const { scene, cameraService } = window.graph;
      const backend = scene.layer.getBackend();
      const gl = backend?.canvas.getContext("webgl2");
      if (!backend || !gl) throw new Error("Missing scene context");
      return times.map((time) => {
        backend.draw({ ...cameraService.getCameraState(), dpr: 1, time, dimColor: scene.store.getDimColor() });
        return {
          pixels: [
            [480, 180],
            [488, 184],
          ].map(([x, y]) => {
            const pixel = new Uint8Array(4);
            gl.readPixels(x, gl.drawingBufferHeight - y - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            return Array.from(pixel);
          }),
          bytes: backend.stats.lastUploadBytes,
        };
      });
    }, times);
  };
  const arrowColor = [22, 65, 106, 255];
  const gradient = await draw([0, 1]);
  expect(gradient.map(({ pixels }) => pixels[1])).toEqual([arrowColor, arrowColor]);
  expect(gradient[1].pixels[0]).not.toEqual(gradient[0].pixels[0]);
  expect(gradient[1].bytes).toBe(0);

  await page.evaluate(() => (window as unknown as { arrowPaint(preset: "dash"): void }).arrowPaint("dash"));
  const dash = await draw([(378.5 - 12) / 40, (378.5 - 36) / 40]);
  expect(dash.map(({ pixels }) => pixels.map((pixel) => pixel[3]))).toEqual([
    [255, 255],
    [0, 255],
  ]);
  expect(dash.map(({ pixels }) => pixels[1])).toEqual([arrowColor, arrowColor]);
  expect(dash[1].bytes).toBe(0);

  await graph.evaluate((graph) => graph.updateSettings({ showConnectionArrows: false }));
  expect((await draw([(378.5 - 12) / 40]))[0].pixels[1][3]).toBe(0);
});

test("effect scale ranges keep resident paths, stop animation and preserve custom depth", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");
  await page.evaluate(() => {
    const { defineSceneEffect, lineSegment } = window.GraphModule;
    const { scene, cameraService } = window.graph;
    cameraService.set({ x: 0, y: 0, scale: 1 });
    const red = defineSceneEffect({
      kind: "path",
      animated: true,
      fragment: `
        #if GRAPH_PATH_FRAGMENT != 1
        #error Expected the path fragment contract
        #endif
        vec4 effect(PathFragment f, vec4 color) { return vec4(u_tint, 1.); }
      `,
      uniforms: { tint: { type: "vec3", value: [1, 0, 0] } },
    });
    (window as unknown as TEffectTestWindow).sceneEffectTest = {
      setFirstTint: (tint) => {
        red.uniforms.tint.value = tint;
      },
      toggleFirst: () => undefined,
    };
    const depth = defineSceneEffect({
      kind: "path",
      animated: true,
      fragment: `
        vec4 effect(PathFragment f, vec4 color) {
          gl_FragDepth = gl_FragCoord.z;
          return vec4(1., 0., 0., 1.);
        }
      `,
    });
    const comment = defineSceneEffect({
      kind: "path",
      animated: true,
      fragment: `// gl_FragDepth is deliberately not written by this effect.
        vec4 effect(PathFragment f, vec4 color) { return vec4(1., 0., 0., 1.); }`,
    });
    [red, red, depth, comment].forEach((effect, i) => {
      scene.store.add({
        id: `scoped-${i}`,
        x: 0,
        y: 0,
        zIndex: i,
        bounds: { minX: 100, minY: 95 + i * 80, maxX: 400, maxY: 105 + i * 80 },
        primitives: [
          {
            kind: "path",
            segments: new Float32Array(lineSegment({ x: 100, y: 100 + i * 80 }, { x: 400, y: 100 + i * 80 })),
            stroke: { color: "#0000ff", width: 12 },
            effect: { ...effect.use([]), minScale: i === 1 ? 0.75 : 0.5, maxScale: 1.25 },
            interaction: { selected: true, hovered: false, selectionColor: "#ff00ff" },
            effectShowsSelection: i === 1,
          },
        ],
      });
    });
  });
  await graph.waitForFrames(3);
  const draw = (scale: number, x = 0) =>
    page.evaluate(
      ({ scale, x }) => {
        const { scene, cameraService, scheduler } = window.graph;
        scene.layer.performRender();
        scheduler.performUpdate();
        const backend = scene.layer.getBackend();
        if (!backend) throw new Error("Missing backend");
        const frame = {
          ...cameraService.getCameraState(),
          x,
          scale,
          dpr: 1,
          time: 1.234,
          dimColor: scene.store.getDimColor(),
        };
        backend.draw(frame);
        const uploads = backend.stats.lastUploadBytes;
        const animated = backend.draw(frame);
        const gl = backend.canvas.getContext("webgl2");
        if (!gl) throw new Error("Missing context");
        const colors = [0, 1, 2, 3].map((i) => {
          const pixel = new Uint8Array(4);
          gl.readPixels(
            Math.floor(250 * scale),
            gl.drawingBufferHeight - Math.floor((100 + i * 80) * scale) - 1,
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixel
          );
          return Array.from(pixel.slice(0, 3));
        });
        return { colors, animated, uploads, error: gl.getError() };
      },
      { scale, x }
    );
  const blue = [0, 0, 255];
  const red = [255, 0, 0];
  const selected = [255, 0, 255];
  for (const [scale, colors, animated] of [
    [0.25, [blue, selected, blue, blue], false],
    [0.5, [red, selected, red, red], true],
    [0.75, [red, red, red, red], true],
    [1.25, [blue, selected, blue, blue], false],
    [0.75, [red, red, red, red], true],
  ] as const) {
    const result = await draw(scale);
    expect(result.colors, `scale ${scale}`).toEqual(colors);
    expect(result.animated, `scale ${scale}`).toBe(animated);
    expect(result.uploads).toBe(0);
    expect(result.error).toBe(0);
  }
  expect((await draw(1, 10000)).animated, "offscreen effects stop requesting frames").toBe(false);
  await page.evaluate(async () => {
    const canvas = window.graph.scene.layer.getBackend()?.canvas;
    const extension = canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!canvas || !extension) throw new Error("Context loss extension unavailable");
    await new Promise<void>((resolve) => {
      canvas.addEventListener("webglcontextrestored", () => resolve(), { once: true });
      canvas.addEventListener("webglcontextlost", () => setTimeout(() => extension.restoreContext(), 100), {
        once: true,
      });
      extension.loseContext();
    });
  });
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");
  expect((await draw(0.25)).colors, "plain siblings survive context restoration").toEqual([blue, selected, blue, blue]);
  expect((await draw(1)).colors, "custom depth effects resume after restoration").toEqual([red, red, red, red]);
  await graph.evaluate((each) => each.cameraService.set({ scale: 0.25 }));
  await graph.waitForFrames(3);
  const wakes = await page.evaluate(async () => {
    const backend = window.graph.scene.layer.getBackend();
    if (!backend) throw new Error("Missing backend");
    const original = backend.draw.bind(backend);
    let count = 0;
    backend.draw = (frame) => {
      count++;
      return original(frame);
    };
    (window as unknown as TEffectTestWindow).sceneEffectTest.setFirstTint([0, 1, 0]);
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    backend.draw = original;
    return count;
  });
  expect(wakes, "inactive uniforms do not wake the renderer").toBe(0);
  expect((await draw(1)).colors, "reactivation reads the latest uniforms").toEqual([
    [0, 255, 0],
    [0, 255, 0],
    red,
    red,
  ]);
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.graph.scene.store.update(`scoped-${i}`, { hidden: true });
  });
  expect((await draw(1)).animated, "hidden effects stop requesting frames").toBe(false);
});

test("mixed gradients animate within their scale range without replacing the address stream", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");
  await page.evaluate(() => {
    const { pathGradient, lineSegment } = window.GraphModule;
    const { scene, cameraService } = window.graph;
    cameraService.set({ x: 0, y: 0, scale: 1 });
    for (let i = 0; i < 2; i++)
      scene.store.add({
        id: `mixed-scope-${i}`,
        entityType: "connection",
        x: 0,
        y: 0,
        zIndex: i,
        bounds: { minX: 100, minY: 95 + i * 80, maxX: 400, maxY: 105 + i * 80 },
        primitives: [
          {
            kind: "path",
            segments: new Float32Array(lineSegment({ x: 100, y: 100 + i * 80 }, { x: 400, y: 100 + i * 80 })),
            stroke: { color: "#0000ff", width: 12 },
            interaction: i === 1 ? { selected: true, hovered: false, selectionColor: "#ff00ff" } : undefined,
            effectShowsSelection: i === 1,
            effect: pathGradient.use(
              { from: "#ff0000", to: "#ff00ff", speed: i === 0 ? 0 : 0.5 },
              { minScale: i === 0 ? 0.5 : 0.75, maxScale: 1.25 }
            ),
          },
        ],
      });
  });
  await graph.waitForFrames(3);
  const result = await page.evaluate(() => {
    const { scene, cameraService } = window.graph;
    scene.layer.performRender();
    const backend = scene.layer.getBackend();
    if (!backend) throw new Error("Missing backend");
    const probe = backend as typeof backend & {
      hasMixedVertexWork(): boolean;
      mixedDraw?: { ids: { data: Float32Array } };
      mixedTarget?: unknown;
    };
    // Keep the production mixed pass; bypass only its large-scene performance cutoff.
    probe.hasMixedVertexWork = () => true;
    const gl = backend.canvas.getContext("webgl2");
    if (!gl) throw new Error("Missing context");
    let ids: Float32Array | undefined;
    return [1, 0.5, 0.75, 1.25, 0.5].map((scale) => {
      const frame = {
        ...cameraService.getCameraState(),
        scale,
        dpr: 1,
        time: 1,
        dimColor: scene.store.getDimColor(),
      };
      const animated = backend.draw(frame);
      const previous = ids;
      ids = probe.mixedDraw?.ids.data;
      const pixels = () =>
        [0, 1].map((i) =>
          [175, 325].map((worldX) => {
            const pixel = new Uint8Array(4);
            gl.readPixels(
              Math.floor(worldX * scale),
              gl.drawingBufferHeight - Math.floor((100 + i * 80) * scale) - 1,
              1,
              1,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              pixel
            );
            return Array.from(pixel);
          })
        );
      const samples = pixels();
      const result = {
        scale,
        pixels: samples,
        animated,
        mixed: Boolean(probe.mixedTarget),
        sameIds: previous?.buffer === ids?.buffer && previous?.length === ids?.length,
        uploads: backend.stats.lastUploadBytes,
        error: gl.getError(),
      };
      if (scale !== 1) return result;
      backend.draw({ ...frame, time: 0 });
      return { ...result, laterPixels: pixels(), timeUploadBytes: backend.stats.lastUploadBytes };
    });
  });
  for (const [i, row] of result.entries()) {
    expect(row.mixed).toBe(true);
    expect(row.error).toBe(0);
    if (i > 0) {
      expect(row.sameIds).toBe(true);
      expect(row.uploads).toBe(0);
    }
    const moving = row.scale >= 0.75 && row.scale < 1.25;
    expect(row.animated).toBe(moving);
    if ("laterPixels" in row) {
      expect(row.laterPixels[0]).toEqual(row.pixels[0]);
      expect(row.laterPixels[1].map((pixel) => pixel[2])).toEqual([255, 0]);
      expect(row.laterPixels[1].map((pixel) => pixel[3])).toEqual([255, 255]);
      expect(row.timeUploadBytes).toBe(0);
    }
    for (const [line, samples] of row.pixels.entries()) {
      const active = row.scale >= (line === 0 ? 0.5 : 0.75) && row.scale < 1.25;
      if (!active) {
        const base = line === 0 ? [0, 0, 255, 255] : [255, 0, 255, 255];
        expect(samples).toEqual([base, base]);
        continue;
      }
      const blue = line === 0 ? [64, 191] : [0, 255];
      for (const [sample, pixel] of samples.entries()) {
        expect([pixel[0], pixel[1], pixel[3]]).toEqual([255, 0, 255]);
        expect(Math.abs(pixel[2] - blue[sample])).toBeLessThanOrEqual(2);
      }
    }
  }
});

test("alternating stock effects share a native draw without changing translucent pixels", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");
  await page.evaluate(() => {
    const { dashFlow, pathGradient, lineSegment, bezierSegment } = window.GraphModule;
    const { scene, cameraService } = window.graph;
    cameraService.set({ x: 0, y: 0, scale: 1 });
    for (let i = 0; i < 48; i++) {
      const effect =
        i % 3 === 0
          ? undefined
          : i % 3 === 1
            ? dashFlow.use({ pattern: [12, 8], speed: 30 })
            : pathGradient.use({ from: "#20b548", to: "#f2b841" }, { minScale: 0.5 });
      scene.store.add({
        id: `alternating-${i}`,
        entityType: "connection",
        x: 0,
        y: 0,
        zIndex: 0,
        bounds: { minX: 90, minY: 60, maxX: 410, maxY: 165 },
        primitives: [
          {
            kind: "path",
            segments: new Float32Array(
              i % 2
                ? bezierSegment(
                    { x: 100, y: 100 + i * 0.5 },
                    { x: 200, y: 70 },
                    { x: 300, y: 150 },
                    { x: 400, y: 100 + i * 0.5 }
                  )
                : lineSegment({ x: 100, y: 100 + i * 0.5 }, { x: 400, y: 100 + i * 0.5 })
            ),
            part: "line",
            stroke: { color: i % 3 === 0 ? "rgba(20,80,220,0.6)" : i % 3 === 1 ? "#e56918" : "#20b548", width: 12 },
            effect,
          },
        ],
      });
    }
    scene.store.add({
      id: "opaque-cover",
      x: 0,
      y: 0,
      zIndex: 1,
      bounds: { minX: 230, minY: 95, maxX: 265, maxY: 125 },
      primitives: [{ kind: "rect", x: 230, y: 95, width: 35, height: 30, fill: "#543321" }],
    });
  });
  await graph.waitForFrames(3);
  const result = await page.evaluate(() => {
    const { scene, cameraService, scheduler } = window.graph;
    scene.layer.performRender();
    const backend = scene.layer.getBackend();
    if (!backend) throw new Error("Missing backend");
    const probe = backend as typeof backend & {
      prepareStockPaths(...args: unknown[]): { plan: { commands: { native?: unknown }[] } } | undefined;
      prepareMixedPlane(frame: unknown, opaque: unknown, translucent: unknown, physical: boolean): unknown;
      hasMixedVertexWork(): boolean;
      translucentFrameDraws: unknown;
      orderedStockPaths(...args: unknown[]): unknown;
      stockOrder?: unknown;
      stockDraw?: unknown;
      preparedGroups: { ordered: readonly unknown[] };
      stockCommands: { last?: unknown };
    };
    const prepare = probe.prepareStockPaths;
    const order = probe.orderedStockPaths;
    const gl = backend.canvas.getContext("webgl2");
    if (!gl) throw new Error("Missing context");
    const pixels = () => {
      const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return data;
    };
    const original = { ...scene.store.get("alternating-24")! };
    const custom = window.GraphModule.defineSceneEffect({
      kind: "path",
      fragment: "vec4 effect(PathFragment f, vec4 color) { return color; }",
    });
    const scopedCustom = window.GraphModule.defineSceneEffect({
      kind: "path",
      extraWidth: 6,
      fragment: `vec4 effect(PathFragment f, vec4 color) {
        gl_FragDepth = 1.0;
        return vec4(0.9, 0.2, 0.7, 0.5);
      }`,
    });
    return ["initial", "raise", "move", "nonpath", "custom", "scoped-custom", "restore"].flatMap((phase) => {
      if (phase === "raise")
        scene.store.setStyle(
          "alternating-3",
          scene.store.defineStyle({ raise: 2, parts: { line: { color: "#ff00ff" } } })
        );
      if (phase === "move") scene.store.update("alternating-3", { x: 13, y: 7 });
      if (phase === "nonpath" || phase === "scoped-custom")
        scene.store.add({
          id: "transparent-cover",
          x: 0,
          y: 0,
          zIndex: 1,
          bounds: { minX: 200, minY: 85, maxX: 300, maxY: 140 },
          primitives: [{ kind: "rect", x: 200, y: 85, width: 100, height: 55, fill: "rgba(255,0,0,0.4)" }],
        });
      if (phase === "custom") {
        scene.store.delete("transparent-cover");
        scene.store.update(original.id, {
          primitives: original.primitives.map((p) => (p.kind === "path" ? { ...p, effect: custom.use([]) } : p)),
        });
      }
      if (phase === "scoped-custom") {
        scene.store.update(original.id, {
          primitives: original.primitives.map((p) =>
            p.kind === "path" ? { ...p, effect: scopedCustom.use([], { minScale: 0.5 }) } : p
          ),
        });
      }
      if (phase === "restore") {
        scene.store.delete("transparent-cover");
        scene.store.update(original.id, { primitives: original.primitives });
      }
      scene.layer.performRender();
      scheduler.performUpdate();
      const scales = phase === "scoped-custom" ? [0.25, 0.75, 0.25] : [0.25, 0.75, 1];
      return scales.map((scale) => {
        const frame = {
          ...cameraService.getCameraState(),
          scale,
          dpr: 2,
          time: 1.234,
          dimColor: scene.store.getDimColor(),
        };
        probe.prepareStockPaths = () => undefined;
        probe.orderedStockPaths = () => undefined;
        backend.draw(frame);
        const reference = pixels(),
          before = backend.stats.drawCalls;
        let native: number | undefined;
        probe.prepareStockPaths = function (...args) {
          const prepared = prepare.apply(this, args);
          native = prepared?.plan.commands.filter((command) => command.native !== undefined).length;
          return prepared;
        };
        probe.orderedStockPaths = order;
        backend.draw(frame);
        probe.prepareStockPaths = prepare;
        const actual = pixels();
        const after = backend.stats.drawCalls;
        let mixedComparison: { usedPhysical: boolean; samePixels: boolean } | undefined;
        if (phase === "initial" && scale === 0.25) {
          const mixed = probe.prepareMixedPlane;
          const workload = probe.hasMixedVertexWork;
          probe.hasMixedVertexWork = () => true;
          let usedPhysical = false;
          probe.prepareMixedPlane = function (...args) {
            const result = mixed.apply(this, args);
            usedPhysical = args[3] && Boolean(result);
            return result;
          };
          backend.draw(frame);
          const fast = pixels();
          probe.prepareMixedPlane = function (frame, opaque) {
            return mixed.call(this, frame, opaque, this.translucentFrameDraws, false);
          };
          backend.draw(frame);
          const sorted = pixels();
          mixedComparison = { usedPhysical, samePixels: fast.every((value, i) => value === sorted[i]) };
          probe.prepareMixedPlane = mixed;
          probe.hasMixedVertexWork = workload;
        }
        return {
          scale,
          phase,
          strict: Boolean(probe.stockOrder),
          hasGroupedCommands: probe.preparedGroups.ordered.length > 0 || Boolean(probe.stockCommands.last),
          before,
          after,
          mixedComparison,
          stock: Boolean(probe.stockDraw),
          native,
          different: actual.reduce((n, value, i) => n + Number(value !== reference[i]), 0),
          error: gl.getError(),
        };
      });
    });
  });
  for (const row of result) {
    if (row.mixedComparison) expect(row.mixedComparison).toEqual({ usedPhysical: true, samePixels: true });
    expect(row.stock).toBe(true);
    expect(row.strict, JSON.stringify(row)).toBe(!["custom", "nonpath", "scoped-custom"].includes(row.phase));
    if (row.strict)
      expect(row.hasGroupedCommands, "release the preceding shared schedule on the stock-only path").toBe(false);
    if (row.phase === "scoped-custom") {
      expect(row.native, "the translucent rect always remains a barrier").toBe(row.scale === 0.25 ? 1 : 2);
    }
    expect(row.before).toBeGreaterThan(40);
    expect(row.after).toBeLessThan(10);
    expect(row.different).toBe(0);
    expect(row.error).toBe(0);
  }
});

test("removed sprite and styled path effects release dense depth ranks", async ({ page }) => {
  const graph = new GraphPageObject(page);
  await graph.initialize({ blocks: [], connections: [], settings: { renderer: "webgl" } });
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable"
  );
  await expect.poll(() => page.evaluate(() => window.graph.scene.$renderer.peek())).toBe("webgl");

  const states = await page.evaluate(async () => {
    const { scene, scheduler } = window.graph;
    const { store } = scene;
    const flush = () => {
      scene.layer.performRender();
      scheduler.performUpdate();
      return scene.$renderer.peek();
    };
    const box = { x: 0, y: 0, zIndex: 1, bounds: { minX: 0, minY: 0, maxX: 20, maxY: 20 } };
    const rect = { kind: "rect" as const, x: 0, y: 0, width: 20, height: 20, fill: "#f00" };
    const image = new Image();
    image.src =
      "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    await image.decode();
    const sprite = {
      kind: "sprite" as const,
      image,
      x: 0,
      y: 0,
      width: 5,
      height: 5,
      effect: { fragment: "vec4 spriteColor(sampler2D a, vec2 uv, float t, vec4 p) { return texture(a, uv); }" },
    };
    store.add({ ...box, id: "temporary", primitives: [sprite] });
    const result = [flush()];
    store.delete("temporary");
    flush();
    for (let i = 0; i < 9999; i++) store.add({ ...box, id: String(i), primitives: [rect] });
    store.add({ ...box, id: "wide", primitives: Array(513).fill(rect) });
    result.push(flush());
    const grow = () => {
      store.update("wide", { primitives: Array(839).fill(rect) });
      result.push(flush());
    };
    grow();
    if (scene.$renderer.peek() !== "webgl") return result;

    const effect = window.GraphModule.defineSceneEffect({
      kind: "path",
      fragment: "vec4 effect(PathFragment f, vec4 color) { return color; }",
    });
    const row = store.defineStyle({ parts: { line: { effect: effect.use([]) } } });
    store.update("wide", { primitives: Array(513).fill(rect) });
    store.update("0", { primitives: [sprite, sprite] });
    store.update("1", {
      primitives: [
        {
          kind: "path",
          part: "line",
          segments: new Float32Array([0, 0, 5, 5, 10, 10, 15, 15]),
          stroke: { width: 2, color: "#00f" },
        },
      ],
    });
    store.setStyle("1", row);
    result.push(flush());
    store.update("0", { primitives: [rect] });
    result.push(flush());
    store.setStyle("1", 0);
    grow();

    // Removing only one user must still protect the remaining shader's absolute depth.
    store.update("wide", { primitives: Array(513).fill(rect) });
    store.setStyle("1", row);
    store.update("0", { primitives: [sprite] });
    result.push(flush());
    store.delete("0");
    grow();
    return result;
  });
  expect(states).toEqual([...Array(7).fill("webgl"), "webgl-fallback"]);
});
