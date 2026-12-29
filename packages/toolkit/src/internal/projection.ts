/** Between degrees, in which features are kept, and the CRSs of the maps. */
import type { BoundingBox } from "@map-worker/core/plugin";

/** Goes from degrees to the units of a CRS and back, x and y on their own. */
export interface Projection {
  readonly x: (longitude: number) => number;
  readonly y: (latitude: number) => number;
  readonly longitude: (x: number) => number;
  readonly latitude: (y: number) => number;
  /** How many meters a unit has at the equator. */
  readonly meters: number;
}

const RADIUS = 6_378_137;
const RADIANS = Math.PI / 180;
/** The poles are infinitely far away in web mercator, and this is far outside of every map. */
const HIGHEST = 89.99;

/** The CRS of most maps on the web. */
export const WEB_MERCATOR = "EPSG:3857";

const same = (value: number): number => value;

const PROJECTIONS: Readonly<Record<string, Projection>> = {
  [WEB_MERCATOR]: {
    x: (longitude) => RADIUS * RADIANS * longitude,
    y: (latitude) => {
      const sine = Math.sin(RADIANS * Math.max(-HIGHEST, Math.min(HIGHEST, latitude)));
      return (RADIUS / 2) * Math.log((1 + sine) / (1 - sine));
    },
    longitude: (x) => x / (RADIUS * RADIANS),
    latitude: (y) => (2 * Math.atan(Math.exp(y / RADIUS))) / RADIANS - 90,
    meters: 1,
  },
  "EPSG:4326": {
    x: same,
    y: same,
    longitude: same,
    latitude: same,
    meters: RADIUS * RADIANS,
  },
};

/** The CRSs that shapes can be drawn in, for `crs` of a layer. */
export const DRAWABLE_CRSS: readonly string[] = Object.keys(PROJECTIONS);

/**
 * Gives the projection of a CRS.
 *
 * @throws Error when it is not one of {@link DRAWABLE_CRSS}.
 */
export function projectionOf(crs: string): Projection {
  const projection = PROJECTIONS[crs];
  if (projection === undefined) {
    throw new Error(`"${crs}" is not possible`);
  }
  return projection;
}

/** A box of a map in degrees, with a margin in the units of the map. */
export function toDegrees(
  { longitude, latitude }: Projection,
  [west, south, east, north]: BoundingBox,
  margin: number,
): BoundingBox {
  return [
    longitude(west - margin),
    latitude(south - margin),
    longitude(east + margin),
    latitude(north + margin),
  ];
}

/** A box in degrees as one of a map, with a margin in the units of the map. */
export function fromDegrees(
  { x, y }: Projection,
  [west, south, east, north]: BoundingBox,
  margin: number,
): BoundingBox {
  return [x(west) - margin, y(south) - margin, x(east) + margin, y(north) + margin];
}
