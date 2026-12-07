import { once } from "node:events";

/** Trace the page's main thread during measured pan/idle steps, excluding warmup. */
export async function measureMemory(page, modes, options) {
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      if (["MajorGC", "MinorGC", "culling-start", "culling-end"].includes(event.name)) {
        events.push(event);
      }
    }
  });
  try {
    await cdp.send("Performance.enable");
    await page.exposeFunction("readBenchHeap", async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      const heap = metrics.find(({ name }) => name === "JSHeapUsedSize");
      if (!heap) throw new Error("CDP did not return JSHeapUsedSize");
      return heap.value;
    });
    const result = {};
    for (const mode of modes) {
      events.length = 0;
      await cdp.send("Tracing.start", {
        categories: "devtools.timeline,blink.user_timing",
        transferMode: "ReportEvents",
      });
      const { heapStart, heapEnd } = await page.evaluate((o) => window.bench.run(o), {
        ...options,
        mode,
        profileMemory: true,
      });
      const complete = once(cdp, "Tracing.tracingComplete");
      await cdp.send("Tracing.end");
      const [summary] = await complete;
      if (summary.dataLossOccurred) throw new Error("CDP dropped trace events");
      const start = events.find(({ name }) => name === "culling-start");
      const end = events.find(({ name }) => name === "culling-end");
      if (!start || !end || start.pid !== end.pid || start.tid !== end.tid || end.ts <= start.ts) {
        throw new Error("Missing measured window in the renderer trace");
      }
      const gc = events.filter(
        ({ name, ph, ts, pid, tid }) =>
          (name === "MajorGC" || name === "MinorGC") &&
          (ph === "X" || ph === "B") &&
          pid === start.pid &&
          tid === start.tid &&
          ts >= start.ts &&
          ts < end.ts
      ).length;
      result[mode] = { gc, heapStart, heapEnd };
    }
    return result;
  } finally {
    await cdp.detach();
  }
}
