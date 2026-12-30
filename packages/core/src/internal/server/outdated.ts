import type { CachedImage } from "../../cache-types.js";
import type { BoundingBox, OutdatedArea } from "../../types.js";

/** What an image shows, whether it is finished or not. */
export type Shown = Pick<CachedImage, "layers" | "crs" | "bbox">;

function overlap(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/**
 * Whether an area can be in an image. It is taken as such when that cannot be known, which is so when
 * there is no area in the CRS of the image.
 */
function canBeIn({ crs, bbox }: Shown, area: OutdatedArea): boolean {
  const { areas = area.bbox === undefined ? [] : [{ crs: area.crs ?? crs, bbox: area.bbox }] } =
    area;
  const own = areas.filter((one) => one.crs === crs);
  return own.length === 0 || own.some((one) => overlap(one.bbox, bbox));
}

/**
 * Whether an image is not right any more. When that cannot be known, it is taken as such: for
 * an area in another CRS, and for the default style, which can be the one that has changed.
 *
 * @param names - The layer of `area`, and those inside of it.
 */
export function isOutdated(shown: Shown, area: OutdatedArea, names: ReadonlySet<string>): boolean {
  return (
    shown.layers.some(
      ({ layer, style }) =>
        names.has(layer) &&
        (area.style === undefined || style === undefined || style === area.style),
    ) && canBeIn(shown, area)
  );
}
