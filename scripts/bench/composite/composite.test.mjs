import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import test from "node:test";
import assert from "node:assert/strict";
import { cases, grids, counts, distributions, primitives, selection } from "./workload.mjs";
import { windows, validateGpu, validateCanvas } from "./metrics.mjs";
import { visibilityCase, trajectory, glyphStats, editStamp } from "./visibility.mjs";
import { checkMarker } from "./markers.mjs";
import { expectedFrames, visibilitySummary, validateRun, checkReference } from "./protocol.mjs";
import { provenance, hash } from "./provenance.mjs";
import { instrument } from "./diagnostics.mjs";
import { InstanceRanges } from "../../../packages/graph/src/lib/scene/webgl/instances/InstanceRanges.ts";

test("large grid is opt-in and keeps the reference workload", () => {
  const sizes = (args) => [...new Set([...cases(args)].map((c) => c.size))];
  assert.deepEqual(sizes({}), [4000]);
  assert.deepEqual(sizes({ smoke: true }), [1000]);
  assert.deepEqual(sizes({ matrix: true }), [1000, 4000]);
  assert.deepEqual(sizes({ matrix: true, size: "9000" }), [9000]);
  assert.equal([...cases({ matrix: true })].length, 236);
  assert.equal([...cases({ matrix: true, size: "9000" })].length, 118);
  assert.deepEqual(grids[9000], { columns: 120, stride: 548 });
  const large = [...cases({ size: "9000" })];
  assert.equal(large.length, 4);
  for (const c of large) {
    assert.equal(c.count, 200);
    assert.equal(c.frames, 200);
    assert.equal(c.distribution, "scattered");
    assert.equal(c.seed, 42);
  }
  assert.throws(() => [...cases({ size: "8000" })], /Invalid size/);
});

test("scattered IDs cover every large-grid owner in the measured window and tail", () => {
  const counts = new Uint16Array(9000);
  for (let f = 223; f >= 24; f--) {
    const ids = selection(9000, 200, "scattered", f, 42);
    assert.equal(new Set(ids).size, 200);
    for (const id of ids) counts[id]++;
    if (f === 124) assert.deepEqual([Math.min(...counts), Math.max(...counts)], [2, 3]);
  }
  assert.deepEqual([Math.min(...counts), Math.max(...counts)], [4, 6]);
});

test("visual runs require software Canvas and cannot be timed as hardware", () => {
  const options = { "visual-only": true, size: "9000" };
  assert.deepEqual(
    [...cases(options)].map((c) => [c.renderer, c.api]),
    [
      ["canvas", "store"],
      ["canvas", "block"],
    ]
  );
  assert.throws(() => [...cases({ ...options, renderer: "webgl" })]);
  assert.throws(() => [...cases({ ...options, diagnostic: true })]);
  validateCanvas("disabled_software", true);
  validateCanvas("enabled", false);
  assert.throws(() => validateCanvas("disabled_software", false));
  assert.throws(() => validateCanvas("enabled", true));
});

test("each distribution updates exactly the requested number of distinct owners", () => {
  for (const size of [1000, 4000, 9000])
    for (const count of counts)
      for (const kind of distributions)
        for (const frame of [0, 23, 24, 223]) {
          const ids = selection(size, count, kind, frame, 42);
          assert.equal(new Set(ids).size, count);
          assert.ok(ids.every((id) => id >= 0 && id < size));
          assert.deepEqual(ids, selection(size, count, kind, frame, 42));
          if (kind === "scattered" && size >= 4000)
            ids.forEach((id, j) => assert.equal(id, (47 * frame + 548 * j) % size));
        }
  assert.notDeepEqual(selection(4000, 20, "random", 1, 1), selection(4000, 20, "random", 1, 2));
});
test("composite preserves paint order and changes only progress and label", () => {
  const a = primitives(9, 0);
  assert.deepEqual(
    a.map((p) => p.kind),
    [...Array(4).fill("rect"), ...Array(12).fill("circle"), ...Array(4).fill("rect"), "text", "text"]
  );
  assert.ok(a.filter((p) => p.kind === "rect").every((p) => p.radius === 3));
  assert.equal(new Set(a.map((p) => p.part)).size, 12);
  assert.equal(a[21].text, "Done 9%");
  a[3].width++;
  assert.deepEqual(a, primitives(9, 1, "geometry"));
  a[21].text = "Done 10%";
  assert.deepEqual(a, primitives(9, 1, "content"));
  a[3].width--;
  assert.deepEqual(a, primitives(9, 1, "text"));
});
test("frame sequence and nearest-rank tail reject dropped or repeated work", () => {
  const rows = [10, 10, 20, 60].map((dt, i) => ({ frame: 24 + i, dt, draws: 1 }));
  const { all, early, steady } = windows(rows, 24);
  assert.equal(all.fps, 40);
  assert.equal(early.fps, 100);
  assert.equal(steady.fps, 25);
  assert.equal(steady.p95, 60);
  assert.equal(all.over50, 1);
  assert.equal(all.over33, 1);
  assert.equal(steady.over33Fraction, 0.5);
  assert.equal(early.over33Fraction, 0);
  assert.throws(() => windows(rows, 0));
  rows[2].draws = 0;
  assert.throws(() => windows(rows, 24));
});
test("software rendering and disabled acceleration are rejected", () => {
  const gpu = {
    auxAttributes: { glRenderer: "ANGLE (SwiftShader)" },
    featureStatus: { webgl: "enabled", gpu_compositing: "enabled_on" },
  };
  assert.throws(() => validateGpu(gpu));
  gpu.auxAttributes.glRenderer = "ANGLE (Metal)";
  validateGpu(gpu);
  gpu.featureStatus.webgl = "disabled";
  assert.throws(() => validateGpu(gpu));
});
test("diagnostics separate dirty bytes before merging from submitted bytes and live capacity", () => {
  class Backend {
    encode() {}
  }
  const gl = {
    ARRAY_BUFFER: 1,
    COPY_READ_BUFFER: 2,
    bindBuffer() {},
    bindVertexArray() {},
    bufferData() {},
    bufferSubData() {},
    deleteBuffer() {},
    copyBufferSubData() {},
  };
  class Buffer {
    byteLength = 64;
    resize() {}
  }
  const snapshot = instrument(InstanceRanges, Backend, Buffer, gl);
  const ranges = new InstanceRanges(2);
  for (let i = 0; i < 8; i++) ranges.set(String(i), [0, 0]);
  ranges.takeUpload();
  const working = {},
    staging = {};
  gl.bindBuffer(1, working);
  gl.bufferData(1, 64);
  const initial = snapshot();
  assert.equal(initial.capacityBytes, 64);
  assert.equal(initial.bufferDataSizeOnly, 1);
  assert.equal(initial.bufferWrites, 0);
  gl.bindBuffer(2, staging);
  gl.bufferData(2, new Float32Array(10), 0, 1, 6);
  gl.copyBufferSubData(2, 1, 0, 0, 8);
  gl.copyBufferSubData(2, 1, 8, 8, 16);
  const copies = snapshot();
  assert.equal(copies.copyCalls, 2);
  assert.equal(copies.copyBytes, 24);
  assert.equal(copies.bufferDataWithData, 1);
  assert.equal(copies.bufferBytes, 24);
  assert.equal(copies.stagingBytes, 24);
  assert.equal(copies.workingBytes, 64);
  assert.equal(copies.capacityBytes, 88);
  gl.deleteBuffer(staging);
  assert.equal(snapshot().copyCalls, 0);
  for (const id of ["1", "3", "1"]) ranges.set(id, [1, 2]);
  const upload = ranges.takeUpload();
  assert.equal(upload.kind, "range");
  for (const span of upload.spans) gl.bufferSubData(1, span.byteOffset, span.data);
  const result = snapshot();
  assert.equal(result.dirtySpans, 2);
  assert.equal(result.dirtyBytes, 16);
  assert.equal(result.bufferBytes, upload.bytes);
  assert.equal(result.bufferWrites, upload.spans.length);
  new Buffer().resize({ byteLength: 128 });
  assert.equal(snapshot().resizes, 1);
  gl.deleteBuffer(working);
  assert.equal(snapshot().capacityBytes, 0);
});

test("comparison gates methodology, keeps exactness distinct from tolerance and pairs repeats", (t) => {
  const root = mkdtempSync(join(tmpdir(), "composite-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dirs = ["A1", "B1", "A2", "B2"];
  function fixture(dir, dt, overrides = {}, visualOnly = false) {
    const path = join(root, dir);
    mkdirSync(path, { recursive: true });
    const images = {};
    for (const view of ["overview", "detail"]) {
      const image = new PNG({ width: 2, height: 1 });
      image.data.fill(255);
      if (dir === "B1" && view === "overview") image.data[0]--;
      const data = PNG.sync.write(image);
      images[view] = createHash("sha256").update(data).digest("hex");
      writeFileSync(join(path, "case-" + view + ".png"), data);
    }
    const rows = [0, 1].map((frame) => ({ frame, draws: 1, dt }));
    const result = {
      images,
      options: { frames: 2, visualOnly, renderer: "canvas" },
      memory: { post: { usedSize: 1, backingStorageSize: 0 }, empty: { usedSize: 0, backingStorageSize: 0 } },
      summary: windows(rows, 0),
      metadata: {
        browser: "browser",
        features: { "2d_canvas": visualOnly ? "disabled_software" : "enabled" },
        gpu: "gpu",
        harnessHash: "same",
        workloadHash: "same",
        bundleHash: dir[0],
        ...overrides,
      },
    };
    if (visualOnly) {
      delete result.summary;
      delete result.memory;
    }
    writeFileSync(join(path, "case.json"), JSON.stringify(result));
  }
  dirs.forEach((dir, i) => fixture(dir, [10, 20, 20, 40][i]));
  const compare = (...args) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "compare.mjs"), ...dirs, ...args], {
      cwd: root,
      encoding: "utf8",
    });
  const strict = compare();
  assert.equal(strict.status, 1, strict.stderr);
  const { pairs, medians } = JSON.parse(strict.stdout);
  assert.deepEqual(
    medians.map((m) => m.fps),
    [75, 37.5]
  );
  const { artifact, ...diff } = pairs[0].images.overview;
  assert.deepEqual(diff, { exact: false, accepted: false, pixels: 1, maxChannel: 1, total: 1 });
  assert.deepEqual([...PNG.sync.read(readFileSync(join(root, artifact))).data], [255, 0, 255, 255, 0, 0, 0, 255]);
  assert.equal(pairs[0].images.detail.exact, true);
  const tolerant = compare("--tolerance", "1,1,1");
  assert.equal(tolerant.status, 0, tolerant.stderr);
  const result = JSON.parse(tolerant.stdout).pairs[0].images.overview;
  assert.equal(result.exact, false);
  assert.equal(result.accepted, true);
  assert.equal(compare("--tolerance", "1,1,0").status, 1);
  for (const key of ["harnessHash", "workloadHash", "bundleHash"]) {
    fixture("B2", 40, { [key]: "changed" });
    assert.match(compare("--tolerance", "1,1,1").stderr, /Different|Build changed/);
  }
  fixture("B2", 40, {}, true);
  assert.match(compare().stderr, /Different workload or instrumentation/);
  dirs.forEach((dir) => fixture(dir, 10, {}, true));
  const visual = compare("--tolerance", "1,1,1");
  assert.equal(visual.status, 0, visual.stderr);
  const report = JSON.parse(visual.stdout);
  assert.equal(report.medians, undefined);
  assert.equal(report.pairs[0].pair[0].steady, undefined);
  assert.equal(report.pairs[0].images.overview.exact, false);
  fixture("B2", 40, { features: { "2d_canvas": "enabled" } }, true);
  assert.match(compare().stderr, /Different Canvas2D acceleration/);
});

test("only the test profile gates both labels", () => {
  for (const i of [0, 3999, 8999]) {
    const original = primitives(i, 9, "content");
    assert.deepEqual(original, primitives(i, 9, "content", "plain"));
    const lod = primitives(i, 9, "content", "lod");
    assert.equal(lod.length, 22);
    assert.deepEqual(
      lod,
      original.map((p) => (p.kind === "text" ? { ...p, minScale: 0.125 } : p))
    );
  }
  assert.notEqual(primitives(0, 9, "content")[21].text.length, primitives(0, 10, "content")[21].text.length);
});
test("camera and content isolation, boundary order and offscreen updates", () => {
  for (const size of [4000, 9000]) {
    const opts = visibilityCase({ size, visibility: "lod" });
    const plan = trajectory(opts);
    assert.deepEqual(
      plan.slice(200, 208).map((s) => s.scale),
      [0.124, 0.125, 0.126, 0.124, 1, 7.6 / grids[size].columns, null, 1]
    );
    assert.deepEqual(
      trajectory({ ...opts, motion: "camera" }),
      plan.map((s) => ({ ...s, update: false }))
    );
    assert.ok(trajectory({ ...opts, motion: "update" }).every((s) => s.x === 0 && s.y === 0 && s.update));
    assert.ok(
      plan.some((s, f) => s.phase === "away" && s.x < -1280 && selection(size, 200, "scattered", f, 42).includes(0))
    );
  }
  assert.throws(() => visibilityCase({ visibility: "plain", motion: "camera", view: "detail" }));
});
test("marker rejects stale or missing percentage pixels", () => {
  const img = new PNG({ width: 1280, height: 800 });
  const set = (x, v) => (img.data[(35 * 1280 + x) * 4] = v);

  set(180, 255);
  const good = PNG.sync.write(img);
  checkMarker(good, good, 1);
  set(181, 230);
  assert.throws(() => checkMarker(PNG.sync.write(img), good, 1), /Stale/);
  set(180, 0);
  set(181, 0);
  assert.throws(() => checkMarker(PNG.sync.write(img), good, 1), /Missing/);
});
test("glyph holes and spare slots are separate", () => {
  const batch = { ranges: { liveCount: 5, count: 8, buffer: { length: 40 }, floats: 4 } };
  assert.deepEqual(glyphStats({ opaque: batch, translucent: batch }), {
    glyphLive: 10,
    glyphSlots: 16,
    glyphCapacity: 20,
  });
});

test("tour, crossings and sustained threshold have fixed schedules", () => {
  const options = visibilityCase({ visibility: "plain" });
  assert.equal(trajectory(options).length, 644);
  const waves = trajectory({ ...options, route: "waves" });
  assert.equal(waves.length, 249);
  assert.deepEqual(waves.slice(0, 200), trajectory(options).slice(0, 200));
  for (let i = 0; i < 12; i++) {
    const cycle = waves.slice(200 + i * 4, 204 + i * 4);
    assert.deepEqual(
      cycle.map((s) => s.scale),
      [0.124, 0.125, 0.126, 0.1245]
    );
    assert.ok(cycle.every((s) => s.capture && s.update && s.x === 0 && s.y === 0));
  }
  assert.equal(waves.at(-1).scale, 0.124);
  assert.deepEqual(
    trajectory({ ...options, route: "waves", motion: "camera" }),
    waves.map((s) => ({ ...s, update: false }))
  );
  const hold = trajectory({ ...options, route: "hold" });
  assert.equal(hold.length, 403);
  assert.ok(
    hold
      .slice(202, 402)
      .every((s) => s.phase === "threshold" && s.scale === 0.125 && s.update && s.x === 0 && s.y === 0)
  );
  assert.throws(() => visibilityCase({ visibility: "lod", motion: "camera", route: "hold" }));
  assert.throws(() => visibilityCase({ visibility: "lod", motion: "update", route: "waves" }));
  const blocks = [
    { id: "1", meta: { tick: 1 } },
    { id: "2", meta: { tick: 1 } },
  ];
  assert.notEqual(editStamp(blocks), editStamp([...blocks].reverse()));
  assert.notEqual(editStamp(blocks), editStamp([...blocks, { id: "2", meta: { tick: 2 } }]));
});

function crossingRun(args = {}) {
  const options = visibilityCase({ visibility: "lod", route: "waves", ...args });
  const diagnostics = (encodedElements) =>
    options.diagnostic
      ? {
          encodedElements,
          glyphLive: 12,
          glyphSlots: 12,
          glyphCapacity: 16,
          dirtySpans: 1,
          dirtyBytes: 12,
          bufferWrites: 1,
          bufferBytes: 12,
          bufferDataWithData: 0,
          bufferDataSizeOnly: 0,
          copyCalls: 0,
          copyBytes: 0,
          resizes: 0,
          stagingBytes: 0,
          workingBytes: 64,
          capacityBytes: 64,
        }
      : {};
  const rows = Array.from(expectedFrames(options), ({ frame, edits, step: { phase, x, y, scale } }) => ({
    frame,
    edits,
    phase,
    x,
    y,
    scale,
    draws: 1,
    builds: 200,
    encodedPrimitives: 4400,
    dt: frame + 1,
    renderMs: frame,
    toDrawMs: frame + 1,
    wallMs: frame + 2,
    editMs: 1,
    cameraMs: 0,
    uploadBytes: frame,
    uploadWrites: 1,
    drawCalls: 3,
    ...diagnostics(200),
  }));
  const lifecycle = {
    width: 1280,
    height: 800,
    dpr: 1,
    elements: 4000,
    actual: "webgl",
    states: ["canvas", "loading", "webgl"],
    visible: true,
    error: 0,
    draws: 1,
    renderMs: 2,
    encodedPrimitives: 88000,
    ...diagnostics(4000),
  };
  const digest = hash("test");
  return {
    options,
    grid: grids[4000],
    rows,
    initial: { ...lifecycle, scale: 7.6 / 80, builds: 4000, firstMs: 5, gpu: "hardware" },
    replay: { ...lifecycle, scale: rows.at(-1).scale, builds: 0, editMs: 2, wallMs: 4 },
    memory: { empty: { usedSize: 1, backingStorageSize: 0 }, post: { usedSize: 2, backingStorageSize: 1 } },
    metadata: {
      revision: "a".repeat(40),
      dirty: false,
      sourceHash: digest,
      bundleHash: digest,
      workloadHash: digest,
      harnessHash: digest,
      gpu: "hardware",
      browser: "Chromium",
      node: "24",
      platform: "test",
      arch: "test",
      osRelease: "test",
      features: {
        webgl: "enabled",
        gpu_compositing: "enabled",
        "2d_canvas": options.visualOnly ? "disabled_software" : "enabled",
      },
    },
    gc: options.diagnostic ? [] : undefined,
    summary: options.visualOnly ? undefined : visibilitySummary(rows),
  };
}

test("first entry, repeat median and next interval are separate", () => {
  const {
    summary: { entries },
  } = crossingRun();
  assert.deepEqual(entries.first, { frame: 201, renderMs: 201, toDrawMs: 202, nextDt: 203, uploadBytes: 201 });
  assert.equal(entries.repeats.length, 11);
  assert.deepEqual(entries.median, { renderMs: 225, toDrawMs: 226, nextDt: 227, uploadBytes: 225 });
});

test("reject malformed runs even when both sides have the same defect", () => {
  for (const frames of [60, 120]) assert.throws(() => validateRun(crossingRun({ frames })), /length/);
  const quick = crossingRun({ smoke: true });
  assert.throws(() => validateRun(quick), /Smoke/);
  validateRun(quick, undefined, { smoke: true });
  for (const change of [
    (r) => r.rows.pop(),
    (r) => (r.rows[204].phase = "exit"),
    (r) => (r.rows[201].x = 5),
    (r) => (r.rows[203].scale = 0.124),
    (r) => r.rows[10].edits++,
    (r) => r.rows[33].builds--,
    (r) => (r.rows[8].encodedPrimitives = 0),
    (r) => (r.rows[0].draws = 2),
    (r) => (r.rows[20].dt = 0),
    (r) => r.summary.entries.first.nextDt++,
    (r) => delete r.metadata.sourceHash,
    (r) => (r.options.count = 1),
    (r) => (r.initial.dpr = 2),
    (r) => (r.options.diagnostic = true),
    (r) => (r.rows[0].image = "unexpected"),
  ]) {
    const run = crossingRun();
    change(run);
    assert.throws(() => validateRun(run));
  }
  const diag = crossingRun({ diagnostic: true });
  validateRun(diag);
  delete diag.rows[100].bufferBytes;
  assert.throws(() => validateRun(diag), /bufferBytes/);
  const visual = crossingRun({ "visual-only": true });
  assert.throws(() => validateRun(visual), /checkpoint/);
});

test("CLI allows implementation changes but gates methodology, modes and environment", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "visibility-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dirs = ["A", "B"].map((key) => join(dir, key));
  for (const d of dirs) mkdirSync(d);
  function save(i, r) {
    writeFileSync(join(dirs[i], "visibility.json"), JSON.stringify(r));
  }
  function compare(r) {
    save(1, r);
    return spawnSync(process.execPath, [join(import.meta.dirname, "check-visibility.mjs"), ...dirs], {
      encoding: "utf8",
    });
  }
  save(0, crossingRun());
  const other = crossingRun();
  Object.assign(other.metadata, {
    revision: "b".repeat(40),
    sourceHash: hash("different"),
    dirty: true,
    bundleHash: hash("B"),
  });
  const result = compare(other);
  assert.equal(result.status, 0, result.stderr);
  for (const key of ["workloadHash", "harnessHash", "browser", "gpu", "node", "osRelease"]) {
    const run = crossingRun();
    run.metadata[key] = hash("different");
    assert.match(compare(run).stderr, /Different environment/);
  }
  assert.match(compare(crossingRun({ diagnostic: true })).stderr, /Different visibility options/);
  assert.match(compare(crossingRun({ visibility: "plain" })).stderr, /Different visibility options/);
  assert.match(compare(crossingRun({ smoke: true })).stderr, /Smoke/);
});

test("provenance follows the script even when launched outside the checkout", () => {
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import {provenance} from " +
        JSON.stringify(new URL("./provenance.mjs", import.meta.url).href) +
        ";console.log(JSON.stringify(provenance()))",
    ],
    { cwd: tmpdir(), encoding: "utf8" }
  );
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), provenance());
  assert.throws(() => provenance(import.meta.dirname), /checkout/);
});

test("visual checkpoints reject missing files, stale hashes and a missing text pass", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "checkpoints-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = crossingRun({ "visual-only": true });
  const checkpoint = run.rows[199];
  const img = new PNG({ width: 20, height: 20 });
  const blank = PNG.sync.write(img);
  assert.throws(() => checkReference(run.rows[201], blank, blank), /Missing text/);
  img.data[0] = 255;
  const ink = PNG.sync.write(img);
  assert.throws(() => checkReference(run.rows[201], ink, blank), /rebuild/);
  checkpoint.image = hash(ink);
  assert.throws(() => validateRun(run, dir), /ENOENT/);
  writeFileSync(join(dir, "199-overview.png"), blank);
  assert.throws(() => validateRun(run, dir), /Stale checkpoint/);
});

test("every visibility mode requires valid memory, initial render and replay", () => {
  for (const mode of [{}, { diagnostic: true }, { "visual-only": true }]) {
    const run = crossingRun(mode);
    for (const key of ["memory", "initial", "replay"]) {
      const copy = { ...run };
      delete copy[key];
      assert.throws(() => validateRun(copy), new RegExp(key, "i"));
    }
    for (const stage of ["empty", "post"]) {
      for (const field of ["usedSize", "backingStorageSize"]) {
        for (const value of [undefined, null, -1, Infinity, 1.5]) {
          const sample = { ...run.memory[stage], [field]: value };
          assert.throws(() => validateRun({ ...run, memory: { ...run.memory, [stage]: sample } }), /memory/);
        }
      }
    }
    for (const stage of ["initial", "replay"]) {
      const bad = [
        { visible: false },
        { actual: "canvas" },
        { error: 1282 },
        { error: undefined },
        { states: [] },
        { states: ["canvas", "webgl-fallback", "webgl"] },
        { states: ["webgl", "canvas"] },
        { elements: 2 },
        { dpr: 2 },
        { width: 1 },
        { height: 1 },
        { draws: 0 },
        { builds: 42 },
        { encodedPrimitives: 0 },
        { scale: 0.5 },
        { renderMs: NaN },
        { renderMs: -1 },
        ...(stage === "initial"
          ? [{ firstMs: -30 }, { gpu: "other" }]
          : [{ editMs: Infinity }, { wallMs: 1 }, { wallMs: null }]),
        ...(mode.diagnostic
          ? [{ copyBytes: -1 }, { bufferWrites: undefined }, { glyphSlots: 99 }, { capacityBytes: 0 }]
          : []),
      ];
      for (const change of bad) {
        const mutated = { ...run, [stage]: { ...run[stage], ...change } };
        assert.throws(() => validateRun(mutated), new RegExp(stage, "i"), JSON.stringify(change));
      }
    }
  }
});

test("frame counters are safe nonnegative integers even outside the summary window", () => {
  for (const options of [{}, { diagnostic: true }, { "visual-only": true }]) {
    const run = crossingRun(options);
    const row = run.rows[0];
    for (const key of ["drawCalls", "uploadBytes", "uploadWrites"]) {
      const original = row[key];
      for (const value of [undefined, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
        row[key] = value;
        assert.throws(() => validateRun(run), new RegExp(key));
      }
      row[key] = original;
    }
  }
});

test("diagnostic rows require all counters and consistent capacities before the steady tail", () => {
  const run = crossingRun({ diagnostic: true });
  const row = run.rows[0];
  const clean = crossingRun().rows[0];
  assert.ok(run.summary.overview.steady.first > row.frame);
  for (const key of Object.keys(row).filter((k) => !(k in clean))) {
    const original = row[key];
    delete row[key];
    assert.throws(() => validateRun(run), new RegExp(key));
    for (const value of [-77, 0.5]) {
      row[key] = value;
      assert.throws(() => validateRun(run), new RegExp(key));
    }
    row[key] = original;
  }
  for (const change of [{ capacityBytes: 65 }, { glyphLive: 13 }, { glyphCapacity: 11 }]) {
    run.rows[0] = { ...row, ...change };
    assert.throws(() => validateRun(run), /capacityBytes|glyphSlots/);
  }
  run.rows[0] = row;
  validateRun(run);
});

test("GC traces allow empty arrays and events without duration, and check every event", () => {
  const run = crossingRun({ diagnostic: true });
  validateRun(run);
  const event = { name: "MinorGC", offsetUs: 0 };
  validateRun({ ...run, gc: [event, { name: "MajorGC", offsetUs: 1.5, durationUs: 0 }] });
  for (const invalid of [
    null,
    {},
    { ...event, name: "Other" },
    { name: "MinorGC" },
    ...[-1, null, "1", Infinity, NaN].flatMap((value) => [
      { ...event, offsetUs: value },
      { ...event, durationUs: value },
    ]),
  ]) {
    assert.throws(() => validateRun({ ...run, gc: [event, invalid] }), /gc/i);
  }
});

test("suite pins each build across clean, diagnostic, visual and repeated pairs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "visibility-suite-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dirs = [];
  const ink = new PNG({ width: 20, height: 20 });
  ink.data[0] = 255;
  const bytes = PNG.sync.write(ink);
  for (const args of [{}, { diagnostic: true }, { "visual-only": true }, {}]) {
    for (const side of ["a", "b"]) {
      const d = join(dir, String(dirs.length));
      mkdirSync(d);
      dirs.push(d);
      const run = crossingRun(args);
      Object.assign(run.metadata, { sourceHash: hash(side), bundleHash: hash(side + " bundle") });
      for (const { capture, frame, marker } of expectedFrames(run.options)) {
        if (!capture) continue;
        const row = run.rows[frame];
        row.image = hash(bytes);
        writeFileSync(join(d, frame + "-" + row.phase + ".png"), bytes);
        if (marker) {
          row.marker = marker;
          row.reference = hash(bytes);
          writeFileSync(join(d, frame + "-reference.png"), bytes);
        }
      }
      writeFileSync(join(d, "visibility.json"), JSON.stringify(run));
    }
  }
  const compare = () =>
    spawnSync(process.execPath, [join(import.meta.dirname, "check-visibility.mjs"), "--suite", ...dirs], {
      encoding: "utf8",
    });
  const result = compare();
  assert.equal(result.status, 0, result.stderr);
  for (const [index, key] of [
    [5, "sourceHash"],
    [3, "bundleHash"],
    [6, "sourceHash"],
    [7, "bundleHash"],
  ]) {
    const file = join(dirs[index], "visibility.json");
    const saved = readFileSync(file);
    const other = JSON.parse(saved);
    other.metadata[key] = hash("different");
    writeFileSync(file, JSON.stringify(other));
    assert.match(compare().stderr, new RegExp((index % 2 ? "candidate" : "baseline") + ".*" + key, "i"));
    writeFileSync(file, saved);
  }
  const diagnostic = join(dirs[3], "visibility.json");
  const saved = readFileSync(diagnostic);
  const broken = JSON.parse(saved);
  delete broken.rows[0].capacityBytes;
  writeFileSync(diagnostic, JSON.stringify(broken));
  assert.match(compare().stderr, /capacityBytes/);
  writeFileSync(diagnostic, saved);
  // A pair can agree internally while both runs differ from the other modes.
  for (const d of dirs.slice(2, 4)) {
    const file = join(d, "visibility.json");
    const run = JSON.parse(readFileSync(file));
    run.metadata.features["2d_canvas"] = "disabled_software";
    writeFileSync(file, JSON.stringify(run));
  }
  assert.match(compare().stderr, /Different Canvas2D status/);
});
