import type { TRect } from "../../../../utils/types/shapes";

/** A rectangle in world units with a uniform corner radius. */
export type TRoundedRect = TRect & { radius: number };

/** Cubic segments in drawing order (start, two controls, end) and the path length in world units. */
export interface TOutlinePath {
  segments: Float32Array;
  length: number;
}

/** Distance of the cubic control points along the tangents, as a fraction of the radius. */
const KAPPA = 0.5522847498;

function pushStraight(out: number[], x0: number, y0: number, x1: number, y1: number): void {
  const dx = (x1 - x0) / 3;
  const dy = (y1 - y0) / 3;
  out.push(x0, y0, x0 + dx, y0 + dy, x1 - dx, y1 - dy, x1, y1);
}

/**
 * Builds a closed rounded rectangle clockwise from the start of its top edge. Each cubic corner
 * meets its neighbors tangentially so the separate WebGL stroke ribbons join without a notch.
 * @param box - Rectangle in world units. Signed dimensions extend from (x, y) to the opposite
 *   corner. The corner radius is clamped between zero and half the shorter side.
 * @returns Four straight sides and four cubic corners in drawing order, with the rounded perimeter.
 */
export function roundedRectPath(box: TRoundedRect): TOutlinePath {
  const width = Math.abs(box.width);
  const height = Math.abs(box.height);
  const r = Math.max(0, Math.min(box.radius, width / 2, height / 2));
  const k = r * KAPPA;
  const x = Math.min(box.x, box.x + box.width);
  const y = Math.min(box.y, box.y + box.height);
  const right = Math.max(box.x, box.x + box.width);
  const bottom = Math.max(box.y, box.y + box.height);
  const out: number[] = [];
  pushStraight(out, x + r, y, right - r, y);
  out.push(right - r, y, right - r + k, y, right, y + r - k, right, y + r);
  pushStraight(out, right, y + r, right, bottom - r);
  out.push(right, bottom - r, right, bottom - r + k, right - r + k, bottom, right - r, bottom);
  pushStraight(out, right - r, bottom, x + r, bottom);
  out.push(x + r, bottom, x + r - k, bottom, x, bottom - r + k, x, bottom - r);
  pushStraight(out, x, bottom - r, x, y + r);
  out.push(x, y + r, x, y + r - k, x + r - k, y, x + r, y);
  return { segments: new Float32Array(out), length: 2 * (width + height) - 8 * r + 2 * Math.PI * r };
}

/**
 * Builds a closed circle clockwise on screen from its rightmost point.
 * @param cx - Center x-coordinate in world units.
 * @param cy - Center y-coordinate in world units.
 * @param radius - Radius in world units. Negative values collapse the circle to its center.
 * @returns Four cubic arcs in drawing order, with the circle's circumference.
 */
export function circlePath(cx: number, cy: number, radius: number): TOutlinePath {
  const r = Math.max(0, radius);
  const k = r * KAPPA;
  // One quarter per row: p0, c1, c2, p3.
  // prettier-ignore
  const segments = new Float32Array([
    cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r,
    cx, cy + r, cx - k, cy + r, cx - r, cy + k, cx - r, cy,
    cx - r, cy, cx - r, cy - k, cx - k, cy - r, cx, cy - r,
    cx, cy - r, cx + k, cy - r, cx + r, cy - k, cx + r, cy,
  ]);
  return { segments, length: 2 * Math.PI * r };
}
