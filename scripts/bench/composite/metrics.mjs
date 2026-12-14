export function summarize(rows) {
  const intervals = rows.map((r) => r.dt).sort((a, b) => a - b);
  const over33 = intervals.filter((t) => t > 1000 / 30).length;
  const percentile = (p) => intervals[Math.ceil(p * rows.length) - 1];
  const mean = (key) => rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
  const averages = Object.fromEntries(
    Object.keys(rows[0])
      .filter((k) => k !== "frame")
      .map((k) => [k, mean(k)])
  );
  return {
    first: rows[0].frame,
    last: rows.at(-1).frame,
    fps: 1000 / mean("dt"),
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    over16: intervals.filter((t) => t > 1000 / 60).length,
    over33,
    over33Fraction: over33 / rows.length,
    over50: intervals.filter((t) => t > 50).length,
    averages,
  };
}

export function windows(rows, warmup) {
  if (rows.some((r, i) => r.frame !== warmup + i || r.draws !== 1 || !(r.dt > 0)))
    throw Error("Invalid frame sequence, interval or draw count");
  const half = Math.floor(rows.length / 2);
  return { all: summarize(rows), early: summarize(rows.slice(0, half)), steady: summarize(rows.slice(-half)) };
}

export function validateGpu(gpu) {
  const { glRenderer } = gpu.auxAttributes;
  if (
    !glRenderer ||
    /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe|warp/i.test(glRenderer) ||
    !["webgl", "gpu_compositing"].every((k) => gpu.featureStatus[k]?.startsWith("enabled"))
  ) {
    throw Error("Hardware acceleration required: " + JSON.stringify([glRenderer, gpu.featureStatus]));
  }
}

export function validateCanvas(status, visualOnly) {
  if (visualOnly ? status !== "disabled_software" : !status?.startsWith("enabled")) {
    throw Error("Unexpected Canvas2D acceleration status: " + status);
  }
}
