import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { parseArgs } from "node:util";
import { once } from "node:events";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, grids } from "./workload.mjs";
import { hash, provenance, sourceRoot } from "./provenance.mjs";
import { expectedFrames, checkReference, visibilitySummary } from "./protocol.mjs";
import { visibilityCase } from "./visibility.mjs";
import { windows, validateGpu, validateCanvas } from "./metrics.mjs";

const { values: args } = parseArgs({
  options: {
    ...Object.fromEntries(
      [
        "visibility",
        "motion",
        "view",
        "route",
        "out",
        "size",
        "count",
        "distribution",
        "scenario",
        "api",
        "renderer",
        "frames",
        "seed",
      ].map((k) => [k, { type: "string" }])
    ),
    smoke: { type: "boolean" },
    matrix: { type: "boolean" },
    diagnostic: { type: "boolean" },
    "visual-only": { type: "boolean" },
  },
});

async function traceGC(cdp, run) {
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const e of value)
      if (["MajorGC", "MinorGC", "composite-start", "composite-end"].includes(e.name)) events.push(e);
  });
  await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing", transferMode: "ReportEvents" });
  const rows = await run();
  const complete = once(cdp, "Tracing.tracingComplete");
  await cdp.send("Tracing.end");
  const [status] = await complete;
  const start = events.find((e) => e.name === "composite-start"),
    end = events.find((e) => e.name === "composite-end");
  if (status.dataLossOccurred || !start || !end || end.ts <= start.ts) throw Error("Incomplete GC trace");
  const gc = events
    .filter(
      (e) =>
        e.pid === start.pid &&
        e.tid === start.tid &&
        e.ts >= start.ts &&
        e.ts < end.ts &&
        ["X", "B"].includes(e.ph) &&
        ["MajorGC", "MinorGC"].includes(e.name)
    )
    .map((e) => ({ name: e.name, offsetUs: e.ts - start.ts, durationUs: e.dur }));
  return { rows, gc };
}

// Chromium can redact the driver version in the page while CDP reports it.
const device = (name) => name.replace(/, (Unspecified Version|Version .*)\)$/, "");
const suite = args.visibility !== undefined ? [visibilityCase(args)] : [...cases(args)];
if (!args.visibility && (args.motion || args.view || args.route)) throw Error("Supply --visibility");
if (!args.out) throw Error("Supply --out DIR");
if (!suite.length) throw Error("Incompatible benchmark options");
mkdirSync(args.out);
const sources = provenance();
const bundle = await build({
  absWorkingDir: sourceRoot,
  entryPoints: [join(import.meta.dirname, "page.mjs")],
  bundle: true,
  write: false,
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "benchmark-hooks",
      setup(builder) {
        builder.onLoad({ filter: /WebGLSceneBackend\.ts$/ }, ({ path }) => ({
          loader: "ts",
          contents: readFileSync(path, "utf8") + "\nexport { WebGLSceneBackend, DynamicBuffer };",
        }));
      },
    },
  ],
});
const script = bundle.outputFiles[0].text;
const browser = await chromium.launch({
  channel: "chromium",
  args: [
    "--enable-gpu",
    ...(args["visual-only"] ? ["--disable-accelerated-2d-canvas"] : []),
    "--disable-background-timer-throttling",
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
  ],
});
try {
  const session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send("SystemInfo.getInfo");
  validateGpu(gpu);
  if (suite.some((o) => o.renderer === "canvas")) validateCanvas(gpu.featureStatus["2d_canvas"], !!args["visual-only"]);
  const metadata = {
    ...sources,
    bundleHash: hash(script),
    browser: browser.version(),
    gpu: gpu.auxAttributes.glRenderer,
    features: gpu.featureStatus,
  };
  for (const options of suite) {
    const key = [
      options.size,
      options.renderer,
      options.api,
      options.scenario,
      options.distribution,
      options.count,
    ].join("-");
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    try {
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const cdp = await page.context().newCDPSession(page);
      const memory = async () => {
        await cdp.send("HeapProfiler.collectGarbage");
        const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
        return { usedSize, backingStorageSize };
      };
      await page.setContent('<body style="margin:0"><div style="width:1280px;height:800px"></div></body>');
      await page.addStyleTag({ path: join(import.meta.dirname, "../../../packages/graph/src/services/Layer.css") });
      await page.addScriptTag({ content: script });
      const empty = await memory();
      const initial = await page.evaluate((o) => window.init(o), options);
      if (options.renderer === "webgl" && (!initial.gpu || device(initial.gpu) !== device(metadata.gpu)))
        throw Error("Unexpected WebGL device " + JSON.stringify([metadata.gpu, initial.gpu]));
      if (options.profile) {
        const measured = () => page.evaluate(() => window.visibilityRun());
        const { rows, gc } = options.diagnostic ? await traceGC(cdp, measured) : { rows: await measured() };
        const post = await memory();
        const replay = await page.evaluate(() => window.lifecycle("replay"));
        if (errors.length) throw Error(errors.join("\n"));
        const summary = options.visualOnly ? undefined : visibilitySummary(rows);
        if (options.visualOnly) {
          for (const { frame, capture, marker, ticks } of expectedFrames(options)) {
            if (!capture) continue;
            const row = rows[frame];
            const bytes = Buffer.from(row.png.split(",")[1], "base64");
            row.image = hash(bytes);
            writeFileSync(join(args.out, frame + "-" + row.phase + ".png"), bytes);
            delete row.png;
            if (marker) {
              row.marker = marker;
              const ref = await page.evaluate((state) => window.reference(state), { ticks, scale: row.scale });
              const reference = Buffer.from(ref.split(",")[1], "base64");
              row.reference = hash(reference);
              writeFileSync(join(args.out, frame + "-reference.png"), reference);
              checkReference(row, bytes, reference);
            }
          }
        }
        if (errors.length) throw Error(errors.join("\n"));
        writeFileSync(
          join(args.out, "visibility.json"),
          JSON.stringify(
            {
              metadata,
              options,
              grid: grids[options.size],
              initial,
              rows,
              gc,
              summary,
              memory: { empty, post },
              replay,
            },
            null,
            2
          )
        );
        console.log(options.profile, options.motion, rows.length, "frames");
        continue;
      }
      const run = (n) => page.evaluate((n) => window.run(n), n);
      const first = await run(16);
      const warm = await memory();
      const next = await run(8);
      const measured = () => run(options.frames);
      const { rows, gc } = options.diagnostic ? await traceGC(cdp, measured) : { rows: await measured() };
      const post = await memory();
      windows(first, 0);
      windows(next, 16);
      const summary = windows(rows, 24);
      const images = {};
      for (const view of ["overview", "detail"]) {
        if (view === "detail") await page.evaluate(() => window.zoom());
        const png = await page.screenshot({ path: join(args.out, key + "-" + view + ".png") });
        images[view] = hash(png);
      }
      const output = join(args.out, key + ".json");
      const grid = grids[options.size];
      if (options.visualOnly) {
        if (errors.length) throw Error(errors.join("\n"));
        const { actual, states, scale, width, height, elements } = initial;
        writeFileSync(
          output,
          JSON.stringify(
            { metadata, options, grid, initial: { actual, states, scale, width, height, elements }, images },
            null,
            2
          )
        );
        console.log(key, "visual only");
        continue;
      }
      await page.evaluate(() => window.zoom(false));
      const lifecycle = (kind) => page.evaluate((k) => window.lifecycle(k), kind);
      const replay = options.renderer === "webgl" ? await lifecycle("replay") : null;
      const replacement = await lifecycle("replace");
      if (errors.length) throw Error(errors.join("\n"));
      const result = {
        metadata,
        options,
        grid,
        initial,
        first,
        warmup: next,
        rows,
        summary,
        gc,
        memory: { empty, warm, post },
        images,
        replay,
        replacement,
      };
      writeFileSync(output, JSON.stringify(result, null, 2));
      console.log(key, summary.steady.fps.toFixed(1), "tail FPS");
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
