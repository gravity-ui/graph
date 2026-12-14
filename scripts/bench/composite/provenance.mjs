import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { release } from "node:os";

export const hash = (data) => createHash("sha256").update(data).digest("hex");
export const sourceRoot = resolve(import.meta.dirname, "../../..");

// Resolve Git relative to the bundle entry point, even when launched elsewhere.
export function provenance(root = sourceRoot) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  if (realpathSync(git("rev-parse", "--show-toplevel").trim()) !== realpathSync(root))
    throw Error("Run the benchmark from a Git checkout of its sources");
  const paths = ["packages/graph", "scripts/bench/composite"];
  const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...paths)
    .split("\0")
    .filter((file) => file && existsSync(join(root, file)))
    .sort();
  const digest = (names) => hash(JSON.stringify(names.map((file) => [file, hash(readFileSync(join(root, file)))])));
  const bench = (...names) => digest(names.map((name) => "scripts/bench/composite/" + name + ".mjs"));
  return {
    revision: git("rev-parse", "HEAD").trim(),
    dirty: !!git("status", "--porcelain", "--untracked-files=all", "--", ...paths),
    sourceHash: digest(files),
    workloadHash: bench("workload", "visibility"),
    harnessHash: bench(
      "run",
      "page",
      "diagnostics",
      "metrics",
      "markers",
      "protocol",
      "provenance",
      "check-visibility"
    ),
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
    node: process.version,
  };
}
