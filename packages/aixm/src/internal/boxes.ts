import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";

/** The box around both, or the one that there is. */
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined {
  return a === undefined || b === undefined
    ? (a ?? b)
    : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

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
