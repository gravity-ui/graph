import { PNG } from "pngjs";
import assert from "node:assert/strict";

export function checkMarker(actual, reference, column) {
  const read = (bytes, x) => {
    const image = PNG.sync.read(bytes);
    const crop = new PNG({ width: 120, height: 21 });
    PNG.bitblt(image, crop, 160 * x + 15, 30, 120, 21, 0, 0);
    assert.ok(
      crop.data.some((v, i) => i % 4 === 0 && v > 200),
      "Missing Done label"
    );
    return crop.data;
  };
  assert.ok(read(actual, column).equals(read(reference, column)), "Stale Done label");
}

// At the threshold the individual digits are too small to read. The brightest
// non-text primitive has red 147. Reject a completely missing text pass even
// if both the transition and visible rebuild have the same defect.
export function checkTextPass(bytes) {
  const { data } = PNG.sync.read(bytes);
  for (let i = 0; i < data.length; i += 4) if (data[i] > 160) return;
  assert.fail("Missing text at the visibility threshold");
}
