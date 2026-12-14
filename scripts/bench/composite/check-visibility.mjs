import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { validateRun } from "./protocol.mjs";

const { values, positionals: dirs } = parseArgs({ allowPositionals: true, options: { smoke: { type: "boolean" } } });
assert.equal(dirs.length, 2, "Expected [--smoke] BASELINE CANDIDATE");
const pair = dirs.map((dir) => validateRun(JSON.parse(readFileSync(join(dir, "visibility.json"))), dir, values));
assert.deepEqual(pair[0].environment, pair[1].environment, "Different environment or protocol");
assert.deepEqual(pair[0].options, pair[1].options, "Different visibility options");
for (const [i, row] of pair[0].checkpoints.entries())
  assert.deepEqual(row, pair[1].checkpoints[i], "Mismatch at frame " + i);
console.log(
  values.smoke ? "Smoke only" : "Compatible",
  pair[0].checkpoints.length,
  "frames",
  pair[0].checkpoints.filter((r) => r.image).length,
  "images"
);
