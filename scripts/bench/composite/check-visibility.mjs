import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { validateRun } from "./protocol.mjs";

const { values, positionals: dirs } = parseArgs({
  allowPositionals: true,
  options: { smoke: { type: "boolean" }, suite: { type: "boolean" } },
});
assert.ok(
  values.suite ? dirs.length >= 4 && dirs.length % 2 === 0 : dirs.length === 2,
  "Expected [--smoke] BASELINE CANDIDATE or [--smoke] --suite A1 B1 A2 B2 ..."
);

const builds = [];
const modes = new Map();
let common,
  canvasStatus,
  frames = 0,
  images = 0;
for (let i = 0; i < dirs.length; i += 2) {
  const pair = dirs.slice(i, i + 2).map((dir, side) => {
    const run = JSON.parse(readFileSync(join(dir, "visibility.json")));
    const validated = validateRun(run, dir, values);
    builds[side] ??= run.metadata;
    for (const key of ["sourceHash", "bundleHash"])
      assert.equal(
        run.metadata[key],
        builds[side][key],
        `Different ${side ? "candidate" : "baseline"} ${key} in pair ${i / 2 + 1}`
      );
    return validated;
  });
  const [a, b] = pair;
  assert.deepEqual(a.environment, b.environment, "Different environment or protocol");
  assert.deepEqual(a.options, b.options, "Different visibility options");
  for (const [index, row] of a.checkpoints.entries())
    assert.deepEqual(row, b.checkpoints[index], "Mismatch at frame " + index);
  frames += a.checkpoints.length;
  images += a.checkpoints.filter((r) => r.image).length;
  if (!values.suite) continue;

  const { diagnostic, visualOnly, ...workload } = a.options;
  const { features, ...environment } = a.environment;
  // Only visual runs disable Canvas2D acceleration. All other features must agree.
  const { "2d_canvas": canvas, ...graphics } = features;
  if (!visualOnly) {
    canvasStatus ??= canvas;
    assert.equal(canvas, canvasStatus, "Different Canvas2D status across timed runs");
  }
  const protocol = { workload, environment, graphics };
  common ??= protocol;
  assert.deepEqual(protocol, common, "Different workload or environment across pairs");
  const mode = visualOnly ? "visual" : diagnostic ? "diagnostic" : "clean";
  modes.set(mode, (modes.get(mode) ?? 0) + 1);
}
console.log(values.smoke ? "Smoke only" : "Compatible", frames, "frames", images, "images");
if (values.suite) console.log("Pairs by mode", Object.fromEntries(modes));
