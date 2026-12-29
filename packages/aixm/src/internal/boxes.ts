import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";

/** The box around a geometry. There is none around one without a position. */
export function boxOf({ coordinates }: FeatureGeometry): BoundingBox | undefined {
  let box: BoundingBox | undefined;
  const add = (value: readonly unknown[]): void => {
    const [x, y] = value;
    if (typeof x === "number" && typeof y === "number") {
      box = union(box, [x, y, x, y]);
    } else {
      for (const inner of value) {
        if (Array.isArray(inner)) {
          add(inner);
        }
      }
    }
  };
  add(coordinates);
  return box;
}
