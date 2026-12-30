/** Boxes, and how the map goes to one. */
import type { BoundingBox } from "@map-worker/core";
import type { FitBoundsOptions } from "leaflet";
import type { MapElement } from "@mapez/leaflet-wc";

/** Web mercator ends here. */
const HIGHEST = 85;

/** The box around both, or the only one there is. */
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined {
  if (a === undefined || b === undefined) {
    return a ?? b;
  }
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Shows all of a box in degrees. */
export function zoomTo(
  map: MapElement,
  [west, south, east, north]: BoundingBox,
  options: FitBoundsOptions,
): void {
  map.leaflet?.fitBounds(
    [
      [Math.max(-HIGHEST, south), west],
      [Math.min(HIGHEST, north), east],
    ],
    options,
  );
}
