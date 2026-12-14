export const distributions = ["adjacent", "scattered", "clustered", "random"];
export const counts = [1, 20, 50, 100, 200, 500];
export const scenarios = ["content", "camera", "drag", "styles", "raise", "geometry", "text", "mixed", "churn"];

export const grids = {
  1000: { columns: 40, stride: 137 },
  4000: { columns: 80, stride: 548 },
  9000: { columns: 120, stride: 548 },
};

export function* cases(args) {
  const frames = Number(args.frames ?? (args.smoke ? 8 : 200)),
    seed = Number(args.seed ?? 42);
  if (!Number.isSafeInteger(frames) || frames < 2 || !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw Error("Supply frames >= 2 and a uint32 seed");
  function list(key, allowed, defaults = allowed) {
    if (args[key] === undefined) return defaults;
    const value = typeof allowed[0] === "number" ? Number(args[key]) : args[key];
    if (!allowed.includes(value)) throw Error("Invalid " + key);
    return [value];
  }
  if (args.smoke && args.matrix) throw Error("Choose smoke or matrix");
  const visualOnly = !!args["visual-only"];
  if (visualOnly && (args.diagnostic || (args.renderer && args.renderer !== "canvas")))
    throw Error("Visual-only runs require Canvas without diagnostics");
  const renderers = visualOnly ? ["canvas"] : ["canvas", "webgl"];
  // The larger grid is opt-in even for a complete matrix.
  const defaults = args.matrix ? [1000, 4000] : [args.smoke ? 1000 : 4000];
  const sizes = list("size", Object.keys(grids).map(Number), defaults);
  const modes = list("scenario", scenarios, args.matrix ? scenarios : ["content"]);

  for (const size of sizes)
    for (const renderer of list("renderer", renderers))
      for (const api of list("api", ["store", "block"]))
        for (const scenario of modes) {
          if (api === "block" && !["content", "camera", "geometry", "text"].includes(scenario)) continue;
          const sweep = args.matrix && scenario === "content";
          for (const distribution of list("distribution", distributions, sweep ? distributions : ["scattered"]))
            for (const count of list("count", counts, sweep ? counts : [200]))
              yield {
                size,
                renderer,
                api,
                scenario,
                distribution,
                count,
                seed,
                frames,
                visualOnly,
                diagnostic: !!args.diagnostic,
              };
        }
}

export function selection(size, count, distribution, frame, seed) {
  const start = 47 * frame;
  if (distribution === "random") {
    let state = (seed + Math.imul(frame, 0x9e3779b9)) >>> 0;
    const ids = new Set();
    while (ids.size < count) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      ids.add(Math.floor((state / 2 ** 32) * size));
    }
    return [...ids];
  }
  return Array.from({ length: count }, (_, j) => {
    // 548 has period 250 at size 1000. Use a coprime stride on the small grid.
    if (distribution === "scattered") return (start + j * grids[size].stride) % size;
    if (distribution === "clustered") return (start + (j % 4) * (size / 4) + Math.floor(j / 4)) % size;
    return (start + j) % size;
  });
}

export function position(i, cols) {
  return { x: (i % cols) * 160 + 6, y: Math.floor(i / cols) * 100 + 4 };
}

export function primitives(i, tick, scenario, profile) {
  const rect = (x, y, width, height, k, fill) => ({
    kind: "rect",
    x,
    y,
    width,
    height,
    radius: 3,
    part: "p" + k,
    fill,
  });
  const width = 10 + ((i + (scenario === "text" ? 0 : tick)) % 112);
  const percent = (i + (scenario === "geometry" ? 0 : tick)) % 100;
  const parts = [
    rect(0, 0, 144, 92, 0, "#293a52"),
    rect(3, 3, 138, 21, 1, "#477899"),
    rect(9, 77, 124, 5, 4, "#93aacc"),
    rect(9, 77, width, 5, 5, "#56cfa0"),
  ];
  for (let j = 0; j < 12; j++)
    parts.push({
      kind: "circle",
      cx: j < 6 ? 1 : 143,
      cy: 15 + (j % 6) * 12,
      r: 3,
      fill: "#90cdef",
      part: "p" + (6 + (j % 6)),
    });
  for (let j = 0; j < 4; j++) parts.push(rect(9 + 31 * j, 55, 26, 12, 2, "rgba(80,190,230,0.65)"));
  for (const [j, text] of ["Task " + i, "Done " + percent + "%"].entries()) {
    parts.push({
      kind: "text",
      ...(profile === "lod" ? { minScale: 0.125 } : {}),
      x: 10,
      y: 6 + 24 * j,
      width: 122,
      size: 12,
      lineHeight: 15,
      family: "Arial",
      text,
      color: "#fff",
      part: "p3",
    });
  }
  return parts;
}
