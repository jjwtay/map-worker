/** Between degrees, in which features are kept, and the CRSs of the maps. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Projection } from "../projection-types.js";
import { cylindrical, HIGHEST, METERS_PER_DEGREE, RADIANS, RADIUS } from "./cylindrical.js";

/** The CRS of most maps on the web. */
export const WEB_MERCATOR = "EPSG:3857";

const MERCATOR = cylindrical({
  project: (longitude, latitude) => {
    const sine = Math.sin(RADIANS * Math.max(-HIGHEST, Math.min(HIGHEST, latitude)));
    return [RADIUS * RADIANS * longitude, (RADIUS / 2) * Math.log((1 + sine) / (1 - sine))];
  },
  unproject: (x, y) => [
    x / (RADIUS * RADIANS),
    (2 * Math.atan(Math.exp(y / RADIUS))) / RADIANS - 90,
  ],
  meters: 1,
});
const DEGREES = cylindrical({
  project: (longitude, latitude) => [longitude, latitude],
  unproject: (x, y) => [x, y],
  meters: METERS_PER_DEGREE,
});

const PROJECTIONS: Readonly<Record<string, Projection>> = {
  [WEB_MERCATOR]: MERCATOR,
  "EPSG:4326": DEGREES,
  "CRS:84": DEGREES,
  // The names that web mercator had before it got its own. Many servers still have them.
  "EPSG:900913": MERCATOR,
  "EPSG:102100": MERCATOR,
};

/** The CRSs that shapes can be drawn in without the projections of an application. */
export const DRAWABLE_CRSS: readonly string[] = Object.keys(PROJECTIONS);

/**
 * Gives the projection of a map.
 *
 * @param view - The CRS of the map, such as a request to a layer plugin, and its projection when it is
 * not one of {@link DRAWABLE_CRSS}.
 * @throws Error when there is no projection.
 */
export function projectionOf({
  crs,
  projection = PROJECTIONS[crs],
}: {
  readonly crs: string;
  readonly projection?: Projection | undefined;
}): Projection {
  if (projection === undefined) {
    throw new Error(`"${crs}" is not possible`);
  }
  return projection;
}

/** How much further to the right the same place is in the next copy of the world, on a map that repeats it. */
export const worldWidthOf = ({ project }: Projection): number =>
  project(360, 0)[0] - project(0, 0)[0];

const larger = ([west, south, east, north]: BoundingBox, margin: number): BoundingBox => [
  west - margin,
  south - margin,
  east + margin,
  north + margin,
];

/** A box of a map in degrees, with a margin in the units of the map. */
export function toDegrees(
  { unprojectBox }: Projection,
  box: BoundingBox,
  margin: number,
): BoundingBox {
  return unprojectBox(larger(box, margin));
}

/** A box in degrees as one of a map, with a margin in the units of the map. */
export function fromDegrees(
  { projectBox }: Projection,
  box: BoundingBox,
  margin: number,
): BoundingBox {
  return larger(projectBox(box), margin);
}
