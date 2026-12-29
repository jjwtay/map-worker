import type { BoundingBox } from "@map-worker/core/plugin";

/** The box around both, or the one that there is. */
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined {
  return a === undefined || b === undefined
    ? (a ?? b)
    : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
