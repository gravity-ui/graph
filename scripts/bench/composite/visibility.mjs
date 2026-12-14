import { grids } from "./workload.mjs";

export function visibilityCase(args) {
  const size = Number(args.size ?? 4000),
    frames = Number(args.frames ?? (args.smoke ? 8 : 200));
  const profile = args.visibility,
    route = args.route ?? "tour",
    motion = args.motion ?? "both",
    view = args.view ?? "overview";
  if (
    ![4000, 9000].includes(size) ||
    !Number.isSafeInteger(frames) ||
    frames < 2 ||
    !["plain", "lod"].includes(profile) ||
    !["both", "camera", "update"].includes(motion) ||
    !["overview", "detail"].includes(view) ||
    (view === "detail" && motion !== "update") ||
    !["tour", "waves", "hold"].includes(route) ||
    (route !== "tour" && motion === "update") ||
    (route === "hold" && motion !== "both") ||
    (args.smoke && frames !== 8) ||
    args.matrix ||
    (args.diagnostic && args["visual-only"])
  )
    throw Error("Invalid visibility options");
  const fixed = {
    renderer: "webgl",
    api: "block",
    scenario: "content",
    count: 200,
    distribution: "scattered",
    seed: 42,
  };
  for (const [k, v] of Object.entries(fixed))
    if (args[k] !== undefined && String(args[k]) !== String(v)) throw Error("Expected " + k + " " + v);
  return {
    ...fixed,
    size,
    frames,
    profile,
    route,
    smoke: !!args.smoke,
    motion,
    view,
    diagnostic: !!args.diagnostic,
    visualOnly: !!args["visual-only"],
  };
}

export function trajectory({ size, frames, motion, view, route }) {
  const steps = [],
    cols = grids[size].columns,
    overview = 7.6 / cols;
  function step(phase, scale, x = 0, y = 0, capture = true) {
    steps.push({ phase, scale, x, y, capture, update: motion !== "camera" });
  }
  function hold(phase, scale, x = 0, y = 0, n = frames) {
    for (let i = 0; i < n; i++) {
      const dx = motion === "update" ? 0 : 1 + (i % 32);
      step(phase, scale, x - dx, y, i === n - 1);
    }
  }
  if (motion === "update") {
    hold(view, view === "detail" ? 1 : overview);
    return steps;
  }
  hold("overview", overview);
  if (route === "waves") {
    for (let i = 0; i < 12; i++) {
      step("below", 0.124);
      step("enter", 0.125);
      step("above", 0.126);
      step("exit", 0.1245);
    }
    step("last", 0.124);
    return steps;
  }
  if (route === "hold") {
    step("below", 0.124);
    step("enter", 0.125);
    for (let i = 0; i < frames; i++) step("threshold", 0.125, 0, 0, i === frames - 1);
    step("last", 0.124);
    return steps;
  }
  step("below", 0.124);
  step("enter", 0.125);
  step("above", 0.126);
  step("exit", 0.124);
  step("rapidIn", 1);
  step("rapidOut", overview);
  step("fit", null);
  step("detail", 1);
  hold("near", 1);
  for (let i = 1; i <= 32; i++) step("pan", 1, -80 * i, 0, i === 1 || i % 8 === 0);
  const x = 1280 - 160 * cols,
    y = 800 - 100 * (size / cols);
  step("jump", 1, x, y);
  hold("away", 1, x + 32, y);
  step("return", 1);
  step("hide", overview);
  step("reenter", 1);
  return steps;
}

export function glyphStats({ opaque, translucent }) {
  let glyphLive = 0,
    glyphSlots = 0,
    glyphCapacity = 0;
  for (const { ranges: r } of [opaque, translucent]) {
    glyphLive += r.liveCount;
    glyphSlots += r.count;
    glyphCapacity += r.buffer.length / r.floats;
  }
  if (!(glyphCapacity >= glyphSlots && glyphSlots >= glyphLive)) throw Error("Invalid glyph ranges");
  return { glyphLive, glyphSlots, glyphCapacity };
}

// Fingerprint the actual ordered payload without retaining all blocks in the measured heap.
export function editStamp(blocks) {
  let stamp = 0;
  for (const { id, meta } of blocks) {
    stamp = Math.imul(stamp ^ Number(id), 16777619);
    stamp = Math.imul(stamp ^ meta.tick, 16777619);
  }
  return stamp >>> 0;
}
