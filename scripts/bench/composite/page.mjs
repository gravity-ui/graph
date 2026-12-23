import { InstanceRanges } from "../../../packages/graph/src/lib/scene/webgl/instances/InstanceRanges";
import { WebGLSceneBackend, DynamicBuffer } from "../../../packages/graph/src/lib/scene/webgl/WebGLSceneBackend";
import { Graph } from "../../../packages/graph/src/graph";
import { Block } from "../../../packages/graph/src/components/canvas/blocks/Block";
import { grids, selection, position, primitives } from "./workload.mjs";
import { instrument } from "./diagnostics.mjs";
import { trajectory, glyphStats, editStamp } from "./visibility.mjs";

const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function settle() {
  for (let i = 0; i < 6; i++) await raf();
}

window.init = async (options) => {
  const { size, renderer, api, count, distribution, seed, scenario, diagnostic, profile, motion, visualOnly } = options;
  const cols = grids[size].columns;
  const scale = options.view === "detail" ? 1 : 7.6 / cols;
  const snapshot =
    diagnostic && renderer === "webgl"
      ? instrument(InstanceRanges, WebGLSceneBackend, DynamicBuffer, WebGL2RenderingContext.prototype)
      : () => ({});
  let builds = 0;
  class Composite extends Block {
    schematic() {
      builds++;
      return (this.list = primitives(Number(this.model.id), this.model.meta?.tick ?? 0, scenario, profile));
    }
    detailed() {
      return this.list;
    }
  }
  const blocks = () =>
    Array.from({ length: size }, (_, i) => ({
      id: String(i),
      name: "Task " + i,
      is: "custom",
      ...position(i, cols),
      width: 144,
      height: 92,
      anchors: [],
    }));
  const started = performance.now();
  const graph = new Graph(
    api === "block" ? { blocks: blocks(), settings: { blockComponents: { custom: Composite } } } : {},
    document.body.firstElementChild
  );
  const scene = graph.scene,
    layer = scene.layer,
    store = scene.store;
  const states = [];
  scene.$renderer.subscribe((state) => states.push(state));
  let draws = 0,
    renderMs = 0,
    firstMs;
  let capture = false,
    png,
    drawEnd;
  const render = layer.render;
  layer.render = function (...args) {
    const t = performance.now();
    render.apply(this, args);
    renderMs += performance.now() - t;
    draws++;
    if (profile) {
      drawEnd = performance.now();
      if (capture && draws === 1) png = layer.getBackend().gl.canvas.toDataURL();
    }
    if (scene.$renderer.peek() === renderer && store.size >= size) firstMs ??= performance.now() - started;
  };
  graph.start();
  const colors = ["#293a52", "#477899", "#90cdef", "#e8f4ff", "#93aacc", "#56cfa0"];
  const styles = (scenario === "styles" ? [colors[5], "#ff9900"] : [colors[5]]).map((progress) =>
    store.defineStyle({
      parts: Object.fromEntries(
        Array.from({ length: 12 }, (_, k) => ["p" + k, { color: k === 5 ? progress : colors[k % 6] }])
      ),
    })
  );
  // Give churn replacements fresh IDs so a delete and insert cannot
  // collapse into an update of the same owner.
  const owners = scenario === "churn" ? Array.from({ length: size }, (_, i) => "b" + i) : null;
  function add(i, tick, id = "b" + i) {
    store.add({
      id,
      ...position(i, cols),
      zIndex: i % 8,
      bounds: { minX: -3, minY: 0, maxX: 147, maxY: 92 },
      primitives: primitives(i, tick, scenario),
    });
    store.setStyle(id, styles[0]);
  }
  graph.cameraService.set({ x: profile ? 0 : 10, y: profile ? 0 : 10, scale });
  if (api === "store") for (let i = 0; i < size; i++) add(i, 0);
  if (renderer === "webgl") scene.setRenderer(renderer);
  for (let i = 0; i < 180 && scene.$renderer.peek() !== renderer && !states.includes("webgl-fallback"); i++)
    await raf();
  await settle();
  const backend = layer.getBackend(),
    gl = backend?.gl;
  const canvas = gl?.canvas ?? layer.context.ctx.canvas;
  function check() {
    const actual = scene.$renderer.peek();
    const status = {
      actual,
      states,
      draws,
      elements: store.size,
      dpr: window.devicePixelRatio,
      width: canvas.width,
      height: canvas.height,
      scale: graph.cameraService.getCameraScale(),
      visible: canvas.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
      error: gl?.getError(),
    };
    if (
      actual !== renderer ||
      states.includes("webgl-fallback") ||
      layer.getBackend() !== backend ||
      !!gl !== (renderer === "webgl") ||
      gl?.isContextLost() ||
      status.error ||
      !status.visible ||
      document.hidden ||
      canvas.width !== 1280 ||
      canvas.height !== 800 ||
      store.size !== size
    )
      throw Error(JSON.stringify(status));
    return status;
  }
  const extension = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = extension && gl.getParameter(extension.UNMASKED_RENDERER_WEBGL);
  const glyphs = () => (profile && diagnostic ? glyphStats(backend.glyphs) : {});
  const initial = {
    ...glyphs(),
    ...check(),
    gpu,
    firstMs,
    renderMs,
    builds,
    encodedPrimitives: backend?.stats.encodes,
    ...snapshot(),
  };
  if (firstMs === undefined) throw Error("No initial render");
  let frame = 0;
  const toggles = new Uint8Array(size);
  function edit(f) {
    const tick = f + 1;
    const ids = scenario === "camera" || scenario === "drag" ? [] : selection(size, count, distribution, f, seed);
    if (scenario === "camera") {
      // Only the shared camera edit below.
    } else if (api === "block") {
      graph.updateEntities({ blocks: ids.map((i) => ({ id: String(i), meta: { tick } })) });
    } else if (scenario === "raise") {
      store.raiseMany(ids.map((i) => "b" + i));
    } else if (scenario === "mixed" || scenario === "drag") {
      const raised = [];
      const changed = new Set(ids);
      // Preserve the heavy workload's 20% motion and 10% raise. For the
      // reference stride, every fourth moving owner gets new primitives.
      const moving = Array.from({ length: size / 5 }, (_, j) => (47 * f + 137 * j) % size);
      for (const [j, i] of moving.entries()) {
        const { x, y } = position(i, cols);
        store.update("b" + i, {
          x: x + 8 * Math.sin(f * 0.2),
          y: y + 4 * Math.cos(f * 0.1),
          ...(scenario === "mixed" && changed.delete(i) ? { primitives: primitives(i, tick, scenario) } : {}),
        });
        if (j % 2 === 0) raised.push("b" + i);
      }
      if (scenario === "mixed") {
        for (const i of changed) store.update("b" + i, { primitives: primitives(i, tick, scenario) });
        store.raiseMany(raised);
      }
    } else {
      for (const i of ids) {
        const id = "b" + i;
        if (scenario === "styles") {
          toggles[i] ^= 1;
          store.setStyle(id, styles[toggles[i]]);
        } else if (scenario === "churn") {
          store.delete(owners[i]);
          owners[i] = id + "-" + tick;
          add(i, tick, owners[i]);
        } else store.update(id, { primitives: primitives(i, tick, scenario) });
      }
    }
    graph.cameraService.set({
      x: 15 * Math.cos(f * 0.09),
      y: 10 * Math.sin(f * 0.07),
      scale: scale * (1 + 0.05 * Math.sin(f * 0.08)),
    });
  }
  window.run = async (n) => {
    const rows = [];
    let prev = await raf();
    snapshot();
    performance.mark("composite-start");
    for (let j = 0; j < n; j++) {
      const f = frame++;
      const before = backend?.stats.encodes;
      draws = renderMs = builds = 0;
      const t = performance.now();
      edit(f);
      const editMs = performance.now() - t;
      const now = await raf();
      const stats = backend?.stats;
      rows.push({
        frame: f,
        dt: now - prev,
        draws,
        editMs,
        renderMs,
        builds,
        ...(stats && {
          encodedPrimitives: stats.encodes - before,
          drawCalls: stats.drawCalls,
          uploadBytes: stats.lastUploadBytes,
          uploadWrites: stats.lastUploadWrites,
        }),
        ...snapshot(),
      });
      prev = now;
    }
    performance.mark("composite-end");
    check();
    return rows;
  };

  let saved;
  window.zoom = async (detail = true) => {
    if (detail) {
      const { x, y, scale } = graph.cameraService.getCameraState();
      saved = { x, y, scale };
    }
    graph.cameraService.set(detail ? { x: 0, y: 0, scale: 1 } : saved);
    await settle();
    const status = check();
    if (status.scale !== (detail ? 1 : saved.scale)) throw Error("Wrong image scale");
    return status;
  };
  window.lifecycle = async (kind) => {
    draws = renderMs = builds = 0;
    const before = backend?.stats.encodes;
    snapshot();
    const t = performance.now();
    if (kind === "replay") backend.replay(store, layer.textFrame());
    else if (api === "block") graph.setEntities({ blocks: blocks() });
    else {
      for (let i = 0; i < size; i++) store.delete(owners?.[i] ?? "b" + i);
      for (let i = 0; i < size; i++) add(i, 0);
    }
    layer.performRender();
    const editMs = performance.now() - t;
    for (let i = 0; i < 60 && !draws; i++) await raf();
    const wallMs = performance.now() - t;
    if (!draws) throw Error("Missing lifecycle render");
    await settle();
    return {
      ...check(),
      ...glyphs(),
      editMs,
      wallMs,
      builds,
      renderMs,
      encodedPrimitives: backend && backend.stats.encodes - before,
      ...snapshot(),
    };
  };
  let referencePass = 0;
  if (profile && visualOnly)
    window.reference = async ({ scale, ticks }) => {
      // Rebuild the expected percentages at the same pixel coordinates, outside the trajectory.
      graph.cameraService.set({ x: 0, y: 0, scale });
      await settle();
      const offset = 2800 * ++referencePass;
      graph.updateEntities({
        // Both the percentage (100) and progress bar (112) repeat after 2800 ticks.
        blocks: ticks.map((tick, id) => ({ id: String(id), meta: { tick: tick + offset } })),
      });
      // Camera-only cycles can have identical content. Explicitly request a
      // settled reference render even when the update caused no invalidation.
      await settle();
      draws = 0;
      capture = true;
      png = undefined;
      layer.performRender();
      for (let i = 0; i < 60 && !draws; i++) await raf();
      capture = false;
      check();
      if (!png) throw Error("Missing marker reference");
      return png;
    };
  if (profile)
    window.visibilityRun = async () => {
      const rows = [];
      const plan = trajectory(options);
      let prev = await raf();
      snapshot();
      performance.mark("composite-start");
      for (const [f, s] of plan.entries()) {
        const before = backend.stats.encodes;
        draws = renderMs = builds = 0;
        capture = visualOnly && s.capture;
        png = undefined;
        let blocks = [];
        const start = performance.now();
        if (s.update) {
          const ids = selection(size, count, distribution, f, seed);
          blocks = ids.map((i) => ({ id: String(i), meta: { tick: f + 1 } }));
          graph.updateEntities({ blocks });
        }
        const edited = performance.now();
        if (motion !== "update") {
          if (s.scale === null) graph.zoomTo("center", { transition: 0 });
          else graph.cameraService.set({ x: s.x, y: s.y, scale: s.scale });
        }
        const submitted = performance.now();
        const now = await raf();
        const { x, y, scale } = graph.cameraService.getCameraState();
        if (
          draws !== 1 ||
          now <= prev ||
          (s.scale !== null && (scale !== s.scale || x !== s.x || y !== s.y)) ||
          (s.scale === null && !(scale > 0 && scale < 0.125)) ||
          (capture && !png)
        )
          throw Error(JSON.stringify({ f, s, draws, x, y, scale, prev, now }));
        const stats = backend.stats;
        rows.push({
          frame: f,
          phase: s.phase,
          x,
          y,
          scale,
          dt: now - prev,
          draws,
          editMs: edited - start,
          cameraMs: submitted - edited,
          toDrawMs: drawEnd - start,
          wallMs: performance.now() - start,
          renderMs,
          builds,
          encodedPrimitives: stats.encodes - before,
          drawCalls: stats.drawCalls,
          uploadBytes: stats.lastUploadBytes,
          uploadWrites: stats.lastUploadWrites,
          ...glyphs(),
          ...snapshot(),
          edits: editStamp(blocks),
          ...(png && { png }),
        });
        prev = now;
      }
      capture = false;
      performance.mark("composite-end");
      check();
      return rows;
    };
  return initial;
};
