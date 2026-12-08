import { circlePath, roundedRectPath } from "../outlines";

describe("closed cubic outlines", () => {
  it("draws a circle clockwise from its right edge", () => {
    const { segments, length } = circlePath(3, 5, 2);
    expect(segments).toHaveLength(32);
    expect([0, 8, 16, 24].map((i) => Array.from(segments.slice(i, i + 2)))).toEqual([
      [5, 5],
      [3, 7],
      [1, 5],
      [3, 3],
    ]);
    expect(Array.from(segments.slice(-2))).toEqual([5, 5]);
    expect(segments[3]).toBeCloseTo(5 + (8 * (Math.SQRT2 - 1)) / 3);
    expect(length).toBeCloseTo(4 * Math.PI);
  });

  it("joins four sides and four corners and limits the radius to half the shorter side", () => {
    const box = { x: 2, y: 3, width: 20, height: 8, radius: 5 };
    const { segments, length } = roundedRectPath(box);
    expect(segments).toHaveLength(64);
    expect(Array.from(segments.slice(0, 2))).toEqual([6, 3]);
    for (let i = 0; i < segments.length; i += 8) {
      const next = (i + 8) % segments.length;
      expect(segments.slice(i + 6, i + 8)).toEqual(segments.slice(next, next + 2));
    }
    expect(length).toBeCloseTo(24 + 8 * Math.PI);
    expect(roundedRectPath({ ...box, radius: 0 }).length).toBe(56);
  });

  it("collapses a circle with a negative radius to its center", () => {
    const { segments, length } = circlePath(3, -5, -2);
    expect(length).toBe(0);
    expect(Array.from(segments)).toEqual(Array.from({ length: 16 }, () => [3, -5]).flat());
  });

  it("treats a negative corner radius as a square corner", () => {
    const box = { x: 2, y: 3, width: 20, height: 8 };
    expect(roundedRectPath({ ...box, radius: -3 })).toEqual(roundedRectPath({ ...box, radius: 0 }));
  });

  it.each([
    { x: 22, y: 3, width: -20, height: 8 },
    { x: 2, y: 11, width: 20, height: -8 },
    { x: 22, y: 11, width: -20, height: -8 },
  ])("traces the same clockwise outline for signed dimensions $width × $height", (box) => {
    const path = roundedRectPath({ ...box, radius: 3 });
    const upright = roundedRectPath({ x: 2, y: 3, width: 20, height: 8, radius: 3 });
    expect(path).toEqual(upright);
    expect(Array.from(path.segments.slice(0, 2))).toEqual([5, 3]);
    expect(Array.from(path.segments.slice(6, 8))).toEqual([19, 3]);
    expect(path.length).toBeCloseTo(32 + 6 * Math.PI);
  });
});
