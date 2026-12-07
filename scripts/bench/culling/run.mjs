#!/usr/bin/env node
/**
 * Culling benchmark: main-thread duration of one GraphLayer update while panning or zooming large
 * scenes, for several versions of packages/graph side by side. See README.md.
 *
 *   node scripts/bench/culling/run.mjs --variants base=origin/v2,current=. --scales 0.01,0.02,0.05
 */
import { chromium } from "@playwright/test";
import esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measureMemory } from "./memory.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");

const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}
const list = (value) => String(value).split(",").filter(Boolean);

const variants = list(option("variants", "base=origin/v2,current=.")).map((entry) => {
  const [name, ref = name] = entry.split("=");
  return { name, ref };
});
const scenes = list(option("scenes", "nirvana,playground"));
const scales = list(option("scales", "0.01,0.02,0.05,0.1")).map(Number);
const views = list(option("views", "near"));
const modes = list(option("modes", "pan,zoom"));
const memoryModes = modes.filter((mode) => mode === "pan" || mode === "idle");
const repeats = Number(option("repeats", 3));
const steps = Number(option("steps", 40));
const noopCanvas = Boolean(option("noop", false));
const shuffle = Boolean(option("shuffle", false));
const chunkSize = option("chunk-size", undefined);
const cellTiles = option("cell-tiles", undefined);
const renderers = list(option("renderers", "canvas"));
const effect = option("effect", "none");
const labels = Boolean(option("labels", false));
const firstOnly = Boolean(option("first", false));
const headed = Boolean(option("headed", false));
const shotsDir = option("shots", undefined);

const VIEWS = { full: { width: 1600, height: 1600 }, near: { width: 1600, height: 1000 } };

const work = fs.mkdtempSync(path.join(os.tmpdir(), "graph-culling-bench-"));

/** Builds one variant's bundle and page; `.` is the working tree, anything else a git ref. */
async function build({ name, ref }) {
  let source = path.join(repo, "packages/graph/src");
  if (fs.existsSync(ref) && fs.statSync(ref).isDirectory() && ref !== ".") {
    // A copy of packages/graph/src, for example with one change reverted.
    source = path.resolve(ref);
  } else if (ref !== ".") {
    const target = path.join(work, `src-${name}`);
    fs.mkdirSync(target, { recursive: true });
    const archive = execFileSync(
      "git",
      ["archive", ref, "packages/graph/src", "packages/graph/package.json"],
      { cwd: repo, maxBuffer: 1 << 30 }
    );
    execFileSync("tar", ["-x", "-C", target], { input: archive });
    source = path.join(target, "packages/graph/src");
  }
  await esbuild.build({
    entryPoints: [path.join(here, "entry.ts")],
    bundle: true,
    outfile: path.join(work, `${name}.js`),
    format: "iife",
    platform: "browser",
    // Compile every variant like the published package. Otherwise esbuild picks up whatever tsconfig it
    // finds above each source copy, and class field semantics differ between variants.
    target: ["es2020"],
    tsconfig: path.join(repo, "packages/graph/tsconfig.json"),
    alias: { GRAPH: path.join(source, "index.ts") },
    // A git-ref copy lives outside the repository: resolve the graph package's own dependencies (pnpm does not hoist
    // them to the root) and the root ones.
    nodePaths: [path.join(repo, "packages/graph/node_modules"), path.join(repo, "node_modules")],
    plugins: [
      {
        // Layer styles position the canvases; inject them like the library's consumers do.
        name: "inline-css",
        setup(css) {
          css.onLoad({ filter: /\.css$/ }, async (file) => ({
            contents: `const s=document.createElement("style");s.textContent=${JSON.stringify(
              await fs.promises.readFile(file.path, "utf8")
            )};document.head.appendChild(s);`,
            loader: "js",
          }));
        },
      },
    ],
    logLevel: "error",
  });
  const page = path.join(work, `${name}.html`);
  fs.writeFileSync(
    page,
    `<!doctype html><html><head><style>html,body{margin:0}#root{position:relative}</style></head>` +
      `<body><div id="root"></div><script src="./${name}.js"></script></body></html>`
  );
  return page;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const percentile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

async function countDifferentPixels(browser, a, b) {
  const page = await browser.newPage();
  const url = (buffer) => `data:image/png;base64,${buffer.toString("base64")}`;
  const count = await page.evaluate(
    async ([first, second]) => {
      const load = (src) =>
        new Promise((resolve) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.src = src;
        });
      const pixels = async (src) => {
        const image = await load(src);
        const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      };
      const [left, right] = await Promise.all([pixels(first), pixels(second)]);
      const width = (await load(first)).width;
      let different = 0;
      let delta = 0;
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < left.length; i += 4) {
        const d = Math.max(
          Math.abs(left[i] - right[i]),
          Math.abs(left[i + 1] - right[i + 1]),
          Math.abs(left[i + 2] - right[i + 2]),
          Math.abs(left[i + 3] - right[i + 3])
        );
        if (d) {
          different++;
          delta = Math.max(delta, d);
          const x = (i / 4) % width;
          const y = Math.floor(i / 4 / width);
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        }
      }
      return different
        ? `${different} px differ by up to ${delta} in [${box.join(", ")}]`
        : "identical";
    },
    [url(a), url(b)]
  );
  await page.close();
  return count;
}

const pages = {};
for (const variant of variants) pages[variant.name] = await build(variant);

const browser = await chromium.launch({
  headless: !headed,
  channel: "chromium",
  // Hardware canvas on macOS; elsewhere Chromium picks its default backend.
  args: process.platform === "darwin" ? ["--use-angle=metal", "--use-gl=angle"] : [],
  ignoreDefaultArgs: ["--enable-unsafe-swiftshader"],
});

// The API of every variant, from its bundle's exports: "new" (line classes), "prototype" (connectionsRenderer
// setting) or "none" (canvas only).
const apis = {};
{
  const context = await browser.newContext();
  for (const variant of variants) {
    const page = await context.newPage();
    await page.goto(`file://${pages[variant.name]}`);
    apis[variant.name] = await page.evaluate(() => window.bench.detectApi());
    await page.close();
  }
  await context.close();
}
for (const variant of variants) {
  const api = apis[variant.name];
  if (api === "none" && renderers.includes("webgl")) {
    console.log(`note: ${variant.name} has no WebGL connections: its WebGL column is skipped`);
  }
  if (api !== "new" && effect.startsWith("effects-")) {
    console.log(`note: ${variant.name} has no effect objects: ${effect} draws plain connections`);
  }
}

console.log(
  `repeats=${repeats} steps=${steps}${noopCanvas ? " noop-canvas" : ""}${shuffle ? " shuffle" : ""}${labels ? " labels" : ""}${chunkSize ? ` chunk-size=${chunkSize}` : ""}${cellTiles ? ` cell-tiles=${cellTiles}` : ""}${renderers.join() !== "canvas" ? ` renderers=${renderers.join()}` : ""}${effect !== "none" ? ` effect=${effect}` : ""}`
);
for (const scene of scenes) {
  for (const scale of firstOnly ? [0.01] : scales) {
    for (const view of views) {
      // Every variant x renderer is a column; the first column is the pixel reference.
      const columns = variants.flatMap((variant) =>
        renderers
          .filter((renderer) => renderer !== "webgl" || apis[variant.name] !== "none")
          .map((renderer) => ({
            variant,
            renderer,
            name: `${variant.name}${renderers.length > 1 ? `/${renderer}` : ""}`,
          }))
      );
      const results = Object.fromEntries(
        columns.map(({ name }) => [
          name,
          {
            first: [],
            ...Object.fromEntries(
              modes.map((mode) => [
                mode,
                { update: [], p50: [], p95: [], gl: [], memory: [], timeouts: 0 },
              ])
            ),
          },
        ])
      );
      const shots = {};
      for (let repeat = 0; repeat < repeats; repeat++) {
        // Rotate the order so no variant always runs first.
        const order = columns.map((_, i) => columns[(i + repeat) % columns.length]);
        for (const { name, variant, renderer } of order) {
          const context = await browser.newContext({ viewport: { width: 1700, height: 1700 }, deviceScaleFactor: 2 });
          const page = await context.newPage();
          page.on("pageerror", (error) => console.error(name, error.message));
          await page.goto(`file://${pages[variant.name]}`);
          const info = await page.evaluate((o) => window.bench.setup(o), {
            ...VIEWS[view],
            scene,
            scale,
            noopCanvas,
            shuffle,
            chunkSize: chunkSize && Number(chunkSize),
            cellTiles: cellTiles && Number(cellTiles),
            labels,
            renderer,
            effect,
          });
          results[name].info = info;
          results[name].first.push(info.first[0] + (info.first[1] ?? 0));
          if (!firstOnly) {
            for (const mode of modes) {
              const { samples, frames, gl, timeouts } = await page.evaluate((o) => window.bench.run(o), {
                mode,
                warmup: Math.floor(steps / 2),
                steps,
                scale,
              });
              results[name][mode].update.push(mean(samples) || 0);
              results[name][mode].timeouts += timeouts;
              results[name][mode].p50.push(median(frames));
              results[name][mode].p95.push(percentile(frames, 0.95));
              // WebGL draws per measured frame, in graph-layer frames and in its own loop.
              if (gl?.draws) {
                results[name][mode].gl.push({
                  ms: gl.drawMs / steps,
                  calls: gl.drawCalls / gl.draws,
                  instances: gl.instances / gl.draws,
                  items: gl.items === undefined ? undefined : gl.items / gl.draws,
                  lineInstances: gl.lineInstances === undefined ? undefined : gl.lineInstances / gl.draws,
                  curveInstances: gl.curveInstances === undefined ? undefined : gl.curveInstances / gl.draws,
                });
              }
            }
            if (repeat === 0) {
              await page.evaluate((o) => window.bench.settle(o), { scale });
              shots[name] = await page.screenshot();
              if (shotsDir) {
                fs.mkdirSync(shotsDir, { recursive: true });
                // Column names contain "/" with several renderers; keep one flat directory.
                const file = `${scene}-${scale}-${view}-${name.replaceAll("/", "-")}.png`;
                fs.writeFileSync(path.join(shotsDir, file), shots[name]);
              }
              results[name].draws = await page.evaluate((o) => window.bench.count(o), { scale });
            }
            if (memoryModes.length) {
              const memory = await measureMemory(page, memoryModes, {
                warmup: Math.floor(steps / 2),
                steps,
                scale,
              });
              for (const mode of memoryModes) results[name][mode].memory.push(memory[mode]);
            }
          }
          await context.close();
        }
      }
      for (const { name, renderer: requestedRenderer } of columns) {
        const result = results[name];
        // The renderer the graph really used: "webgl-fallback" means WebGL was requested but is unavailable.
        const renderer = result.info?.renderer;
        const cells = [`first two frames ${median(result.first).toFixed(0)} ms`];
        if (!firstOnly) {
          for (const mode of modes) {
            const { update, p50, p95, gl, memory, timeouts } = result[mode];
            const frames = `${median(p50).toFixed(1)}/${median(p95).toFixed(3)}`;
            let cell = `${mode} ${median(update).toFixed(2)} ms frames ${frames}`;
            if (gl.length) {
              const ms = median(gl.map((value) => value.ms)).toFixed(2);
              const calls = median(gl.map((value) => value.calls)).toFixed(0);
              const instances = median(gl.map((value) => value.instances)).toFixed(0);
              const items = gl.every((value) => value.items !== undefined)
                ? median(gl.map((value) => value.items)).toFixed(0)
                : "n/a";
              cell += ` gl ${ms} ms ${calls} calls ${instances} inst`;
              if (gl.every((value) => value.lineInstances !== undefined)) {
                const lines = median(gl.map((value) => value.lineInstances)).toFixed(0);
                const curves = median(gl.map((value) => value.curveInstances)).toFixed(0);
                cell += ` (${lines} line + ${curves} curve)`;
              }
              cell += ` ${items} items`;
            }
            if (timeouts) cell += ` timeouts ${timeouts}`;
            if (memory.length) {
              const heaps = memory.map(({ heapStart, heapEnd }) => `${heapStart}->${heapEnd}`);
              cell += ` GC [${memory.map((sample) => sample.gc)}] heapUsed bytes [${heaps}]`;
            }
            cells.push(cell);
          }
        }
        // Canvas paint calls are counted outside the timed frames.
        const activeRenderer = result.draws?.renderer ?? renderer ?? requestedRenderer;
        const isCanvas = activeRenderer === "canvas" || activeRenderer === "webgl-fallback";
        if (result.draws && isCanvas) {
          const { strokes, fills, strokeRects, fillRects } = result.draws;
          const rectangles = `rectangle strokes ${strokeRects} fills ${fillRects}`;
          cells.push(`Path2D strokes ${strokes} fills ${fills}, ${rectangles}`);
        }
        if (result.draws?.renderer) {
          const stats = isCanvas ? undefined : result.draws.webgl;
          const calls = isCanvas ? result.draws.drawCalls : stats?.drawCalls;
          cells.push([
            `reference [${result.draws.renderer}] drawCalls ${calls ?? "n/a"}`,
            `instances ${stats?.instances ?? "n/a"} items ${result.draws.items ?? "n/a"}`,
            `uploads ${stats?.uploads ?? "n/a"}`,
          ].join(" "));
          if (stats) cells.push(`lifetimeUploads ${stats.totalUploads ?? "n/a"}`);
        }
        console.log(
          `${scene.padEnd(10)} scale=${String(scale).padEnd(5)} ${view.padEnd(4)} ${name.padEnd(10)}${renderer ? ` [${renderer}]` : ""}`,
          cells.join(" | ")
        );
      }
      if (!firstOnly) {
        for (const { name, renderer } of columns.slice(1)) {
          const sameRenderer = columns.find((column) => column.renderer === renderer);
          const references = new Set([columns[0].name, sameRenderer.name]);
          references.delete(name);
          for (const reference of references) {
            const same = Buffer.compare(shots[reference], shots[name]) === 0;
            // The dash phase depends on time, so screenshots of different columns cannot match.
            const detail =
              effect === "dash"
                ? "n/a (time-dependent effect)"
                : same
                  ? "identical"
                  : await countDifferentPixels(browser, shots[reference], shots[name]);
            console.log(`${" ".repeat(10)} pixels ${name} vs ${reference}: ${detail}`);
          }
        }
      }
    }
  }
}
await browser.close();
fs.rmSync(work, { recursive: true, force: true });
