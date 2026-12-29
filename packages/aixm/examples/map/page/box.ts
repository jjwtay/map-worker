/** Boxes around features. */
import type { BoundingBox } from "@map-worker/core";

export function union(a: BoundingBox | undefined, b: BoundingBox | undefined) {
  if (a === undefined || b === undefined) {
    return a ?? b;
  }
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ] as const;
}

/** The box around the coordinates of a geometry, which are lists of lists of positions. */
export function boxOf(coordinates: unknown): BoundingBox | undefined {
  if (!Array.isArray(coordinates)) {
    return undefined;
  }
  const values: readonly unknown[] = coordinates;
  const [x, y] = values;
  return typeof x === "number" && typeof y === "number"
    ? [x, y, x, y]
    : values.map(boxOf).reduce(union, undefined);
}
