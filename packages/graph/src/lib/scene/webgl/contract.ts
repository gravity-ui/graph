/** A path record occupies one contiguous run of RGBA texels. */
export const PATH_RECORD_TEXELS = 10;

/** Eight sources share the 24 exact integer bits of a Float32 draw ID. The low bits address the record. */
export const MIXED_PATH_SOURCE_BITS = 21;
export const MIXED_PATH_SOURCE_STRIDE = 2 ** MIXED_PATH_SOURCE_BITS;
export const MIXED_PATH_MAX_SOURCES = 8;

/** The low five bits of graph_kinds hold the chord count. The remaining bits describe the source. */
export const PATH_SOURCE_FLAGS = {
  plain: 32,
  gradient: 64,
  overviewPairs: 128,
  split: 256,
} as const;

/** Allow for float32 rounding when the shader adds the origin and projects world coordinates. */
export function float32ProjectionPadding(magnitude: number, pixelRatio = 1): number {
  return (magnitude + 1) * pixelRatio * 2 ** -18;
}
