import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { grids, selection } from "./workload.mjs";
import { trajectory, visibilityCase, editStamp } from "./visibility.mjs";
import { hash } from "./provenance.mjs";
import { summarize, validateGpu } from "./metrics.mjs";
import { checkMarker, checkTextPass } from "./markers.mjs";

export function visibilitySummary(rows) {
  const summary = {};
  for (const phase of new Set(rows.map((r) => r.phase))) {
    const group = rows.filter((r) => r.phase === phase);
    const tail = group
      .slice(-Math.max(1, Math.floor(group.length / 2)))
      .map(({ phase, image, reference, marker, edits, ...r }) => r);
    summary[phase] = {
      worst: Math.max(...group.map((r) => r.dt)),
      maxWall: Math.max(...group.map((r) => r.wallMs)),
      ...(["overview", "near", "away", "threshold", "detail"].includes(phase) && group.length >= 2
        ? { steady: summarize(tail) }
        : {}),
    };
  }
  const entries = rows
    .filter((r) => r.phase === "enter")
    .map((r) => ({
      frame: r.frame,
      renderMs: r.renderMs,
      toDrawMs: r.toDrawMs,
      nextDt: rows[r.frame + 1].dt,
      uploadBytes: r.uploadBytes,
    }));
  if (entries.length) {
    const repeats = entries.slice(1);
    const median = (key) => repeats.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(repeats.length / 2)];
    summary.entries = {
      first: entries[0],
      repeats,
      ...(repeats.length
        ? { median: Object.fromEntries(["renderMs", "toDrawMs", "nextDt", "uploadBytes"].map((k) => [k, median(k)])) }
        : {}),
    };
  }
  return summary;
}

// Reconstruct the expected state independently of the page's actual edit payload.
export function* expectedFrames(options) {
  const ticks = Array(options.size).fill(0);
  for (const [frame, step] of trajectory(options).entries()) {
    const ids = step.update ? selection(options.size, options.count, options.distribution, frame, options.seed) : [];
    const edits = editStamp(ids.map((i) => ({ id: String(i), meta: { tick: frame + 1 } })));
    for (const id of ids) ticks[id] = frame + 1;
    const capture = options.visualOnly && step.capture;
    const reference =
      capture &&
      (step.phase === "enter" || step.phase === "threshold" || (step.scale === 1 && step.x === 0 && step.y === 0));
    const marker = reference ? { id: 1, tick: ticks[1], text: "Done " + ((1 + ticks[1]) % 100) + "%" } : undefined;
    yield { frame, step, edits, capture, marker, ticks };
  }
}

export function checkReference(row, actual, reference) {
  if (row.scale === 1) checkMarker(actual, reference, 1);
  else checkTextPass(actual);
  assert.ok(actual.equals(reference), "Visible rebuild differs at frame " + row.frame);
}

export function validateRun({ metadata, options, grid, initial, rows, gc, summary }, dir, { smoke = false } = {}) {
  const { revision, dirty, bundleHash, sourceHash, ...environment } = metadata;
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.equal(typeof dirty, "boolean");
  for (const digest of [bundleHash, sourceHash, metadata.harnessHash, metadata.workloadHash])
    assert.match(digest, /^[a-f0-9]{64}$/);
  for (const key of ["browser", "gpu", "node", "platform", "arch", "osRelease"])
    assert.ok(metadata[key], "Missing " + key);
  validateGpu({ auxAttributes: { glRenderer: metadata.gpu }, featureStatus: metadata.features });
  if (options.visualOnly) assert.equal(metadata.features["2d_canvas"], "disabled_software");
  assert.deepEqual(
    options,
    visibilityCase({ ...options, visibility: options.profile, "visual-only": options.visualOnly })
  );
  assert.equal(options.smoke, smoke, "Smoke and final runs are separate");
  assert.equal(options.frames, smoke ? 8 : 200, "Unexpected hold length");
  assert.deepEqual(grid, grids[options.size]);
  assert.equal(initial.dpr, 1);
  assert.equal(initial.width, 1280);
  assert.equal(initial.height, 800);
  assert.equal(initial.elements, options.size);
  assert.equal(initial.actual, "webgl");
  assert.equal(Array.isArray(gc), options.diagnostic);
  assert.equal(initial.scale, options.view === "detail" ? 1 : 7.6 / grid.columns);
  assert.equal(rows.length, trajectory(options).length, "Wrong trajectory length");
  const checkpoints = [];
  for (const { frame, step, edits, capture, marker } of expectedFrames(options)) {
    const row = rows[frame];
    const { phase, x, y, scale, image, reference } = row;
    assert.equal(row.frame, frame);
    assert.equal(phase, step.phase);
    assert.equal(row.edits, edits, "Wrong edit sequence at frame " + frame);
    assert.equal(row.draws, 1);
    assert.equal(row.builds, step.update ? options.count : 0);
    assert.equal(row.encodedPrimitives, row.builds * 22);
    for (const key of [
      "dt",
      "editMs",
      "cameraMs",
      "renderMs",
      "toDrawMs",
      "wallMs",
      "uploadBytes",
      "uploadWrites",
      ...(options.diagnostic
        ? ["glyphLive", "glyphSlots", "glyphCapacity", "bufferBytes", "copyBytes", "copyCalls"]
        : []),
    ])
      assert.ok(Number.isFinite(row[key]) && row[key] >= 0, "Invalid " + key);
    assert.ok(row.dt > 0);
    if (options.diagnostic) assert.ok(row.glyphLive <= row.glyphSlots && row.glyphSlots <= row.glyphCapacity);
    assert.equal("bufferBytes" in row, options.diagnostic);
    if (phase === "fit") {
      const width = grid.columns * 160 - 16,
        height = (options.size / grid.columns) * 100 - 8;
      const fit = Math.min(1280 / width, 800 / height);
      assert.ok(
        Math.abs(scale - fit) < 1e-10 &&
          Math.abs(x - (640 - (6 + width / 2) * fit)) < 1e-6 &&
          Math.abs(y - (400 - (4 + height / 2) * fit)) < 1e-6,
        "Invalid Fit"
      );
    } else assert.deepEqual([x, y, scale], [step.x || 0, step.y || 0, step.scale], "Camera mismatch at frame " + frame);
    assert.deepEqual(row.marker, marker);
    assert.equal(image !== undefined, capture, "Missing or unexpected checkpoint at frame " + frame);
    assert.equal(reference !== undefined, !!marker);
    if (capture) {
      const bytes = readFileSync(join(dir, frame + "-" + phase + ".png"));
      assert.equal(hash(bytes), image, "Stale checkpoint at frame " + frame);
      if (marker) {
        const ref = readFileSync(join(dir, frame + "-reference.png"));
        assert.equal(hash(ref), reference);
        checkReference(row, bytes, ref);
      }
    }
    checkpoints.push({ frame, phase, x, y, scale, edits, image, marker });
  }
  assert.deepEqual(summary, options.visualOnly ? undefined : visibilitySummary(rows), "Invalid summary");
  return { environment, options, checkpoints };
}
