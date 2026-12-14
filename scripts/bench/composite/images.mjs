import { PNG } from "pngjs";
import assert from "node:assert/strict";

// Show even a one-level change at full intensity. Compare all four channels
// before painting the binary mask, including RGB under transparent pixels.
export function pixelDiff(left, right) {
  const a = PNG.sync.read(left),
    b = PNG.sync.read(right);
  const { width, height } = a;
  assert.equal(width, b.width, "Image widths differ");
  assert.equal(height, b.height, "Image heights differ");
  const mask = new PNG({ width, height });
  let pixels = 0,
    maxChannel = 0,
    total = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let changed = false;
    for (let j = i; j < i + 4; j++) {
      const delta = Math.abs(a.data[j] - b.data[j]);
      maxChannel = Math.max(maxChannel, delta);
      total += delta;
      if (delta) changed = true;
    }
    if (changed) pixels++;
    mask.data.writeUInt32BE(changed ? 0xff00ffff : 0x000000ff, i);
  }
  return { pixels, maxChannel, total, png: PNG.sync.write(mask) };
}
