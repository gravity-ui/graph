import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pixelDiff } from "./images.mjs";

const { values, positionals: dirs } = parseArgs({
  allowPositionals: true,
  options: {
    tolerance: { type: "string" },
    "diff-dir": { type: "string" },
  },
});
assert.ok(dirs.length >= 2 && dirs.length % 2 === 0, "Expected A1 B1 [A2 B2 ...]");
const tolerance = values.tolerance;
if (tolerance !== undefined) assert.match(tolerance, /^\d+,\d+,\d+$/, "Expected pixels,maxChannel,total");
const limits = tolerance?.split(",").map(Number);
if (limits) assert.ok(limits.every(Number.isSafeInteger) && limits[1] <= 255, "Invalid image tolerance");

let output;
function compareView(name, view, index, results) {
  const file = name.slice(0, -5) + "-" + view + ".png";
  const [a, b] = results.map((result, j) => {
    const data = readFileSync(join(dirs[index + j], file));
    assert.equal(createHash("sha256").update(data).digest("hex"), result.images[view], "Stale image " + file);
    return data;
  });
  if (a.equals(b)) return { exact: true, accepted: true };
  const { pixels, maxChannel, total, png } = pixelDiff(a, b);
  output ??= mkdtempSync(join(values["diff-dir"] ?? ".", "composite-diff-"));
  const artifact = join(output, index / 2 + 1 + "-" + file);
  writeFileSync(artifact, png, { flag: "wx" });
  const accepted = !!limits && pixels <= limits[0] && maxChannel <= limits[1] && total <= limits[2];
  if (!accepted) process.exitCode = 1;
  return { exact: false, accepted, pixels, maxChannel, total, artifact };
}

function median(numbers) {
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function steadyMedians(series) {
  const keys = ["fps", "p50", "p95", "p99", "over33", "over33Fraction"];
  return Object.fromEntries(keys.map((key) => [key, median(series.map((r) => r.summary.steady[key]))]));
}

const files = (dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort();
const cases = files(dirs[0]);
assert.ok(cases.length, "Empty baseline");
for (const dir of dirs.slice(1)) assert.deepEqual(files(dir), cases, "Different case sets");
for (const name of cases) {
  const runs = dirs.map((dir) => JSON.parse(readFileSync(join(dir, name), "utf8")));
  const { metadata, options } = runs[0];
  for (const [index, run] of runs.entries()) {
    assert.deepEqual(run.options, options, "Different workload or instrumentation");
    if (options.renderer === "canvas")
      assert.equal(
        run.metadata.features["2d_canvas"],
        metadata.features["2d_canvas"],
        "Different Canvas2D acceleration"
      );
    for (const key of ["gpu", "browser", "harnessHash", "workloadHash"]) {
      assert.ok(metadata[key], "Missing " + key);
      assert.equal(run.metadata[key], metadata[key], "Different " + key);
    }
    // Revisions may differ between A and B. Repeats of each side must use one build.
    assert.ok(run.metadata.bundleHash, "Missing bundleHash");
    assert.equal(run.metadata.bundleHash, runs[index % 2].metadata.bundleHash, "Build changed between repeats");
  }
  const pairs = [];
  for (let i = 0; i < runs.length; i += 2) {
    const results = runs.slice(i, i + 2);
    const images = Object.fromEntries(
      ["overview", "detail"].map((view) => [view, compareView(name, view, i, results)])
    );
    const pair = results.map(({ metadata, summary, memory }) => ({
      revision: metadata.revision,
      bundleHash: metadata.bundleHash,
      dirty: metadata.dirty,
      ...(options.visualOnly
        ? {}
        : {
            early: summary.early,
            steady: summary.steady,
            heapDelta: memory.post.usedSize - memory.empty.usedSize,
            backingDelta: memory.post.backingStorageSize - memory.empty.backingStorageSize,
          }),
    }));
    pairs.push({ images, pair });
  }
  const medians = options.visualOnly
    ? undefined
    : [0, 1].map((side) => steadyMedians(runs.filter((_, i) => i % 2 === side)));
  console.log(
    JSON.stringify({
      name,
      options,
      harnessHash: metadata.harnessHash,
      workloadHash: metadata.workloadHash,
      tolerance: tolerance ?? null,
      pairs,
      medians,
    })
  );
}
