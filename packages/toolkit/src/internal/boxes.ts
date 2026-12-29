import type { BoundingBox } from "@map-worker/core/plugin";

/** The box around both, or the one that there is. */
export function union(a: BoundingBox, b: BoundingBox | undefined): BoundingBox;
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined;
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined {
  return a === undefined || b === undefined
    ? (a ?? b)
    : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Whether two boxes have something in common, also when they only touch. */
export function overlaps(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/**
 * The box of the pixel of a click, in the CRS of the image.
 *
 * @param request - What a layer plugin is asked for by a click.
 */
export function pixelBox({
  bbox: [west, south, east, north],
  width,
  height,
  i,
  j,
}: {
  readonly bbox: BoundingBox;
  readonly width: number;
  readonly height: number;
  readonly i: number;
  readonly j: number;
}): BoundingBox {
  const [x, y] = [(east - west) / width, (north - south) / height];
  return [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y];
}
