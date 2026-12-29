import type { BoundingBox } from "@map-worker/core/plugin";

/** Whether all of `b` is in `a`. */
export function contains(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[0] && a[1] <= b[1] && b[2] <= a[2] && b[3] <= a[3];
}

export function sizeOf([west, south, east, north]: BoundingBox): number {
  return (east - west) * (north - south);
}
