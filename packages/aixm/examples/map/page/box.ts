/** Boxes around features. */
import type { BoundingBox } from "@map-worker/core";

import { union } from "../../../../../examples/shared/page/index.js";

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
