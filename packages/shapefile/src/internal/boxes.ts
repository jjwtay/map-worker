import type { BoundingBox } from "@map-worker/core/plugin";

/** Whether two boxes touch. */
export function overlaps(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** Whether all of `b` is in `a`. */
export function contains(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[0] && a[1] <= b[1] && b[2] <= a[2] && b[3] <= a[3];
}

/** The box around both. */
export function union(a: BoundingBox, b: BoundingBox): BoundingBox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

export function sizeOf([west, south, east, north]: BoundingBox): number {
  return (east - west) * (north - south);
}
