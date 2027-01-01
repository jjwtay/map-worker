import type { MapProjection, Position, Projection } from "../projection-types.js";
import { curved } from "./curved.js";
import { cylindrical, HIGHEST, METERS_PER_DEGREE } from "./cylindrical.js";
import { singleMap } from "./single-map.js";

/** What rounding does to an x at the edge of the world, as a part of its width. */
const ROUNDING = 1e-9;
/** Where a projection is looked at to see whether it is cylindrical. */
const MERIDIANS = [-150, -90, -30, 30, 90, 150];
const PARALLELS = [-60, -30, 30, 60];

const isFinitePosition = ([x, y]: Position): boolean => Number.isFinite(x) && Number.isFinite(y);

/** Whether x only depends on the longitude, and y only on the latitude. */
function isStraight(project: Projection["project"], worldWidth: number): boolean {
  const isSame = (a: number, b: number): boolean => Math.abs(a - b) <= worldWidth * ROUNDING;
  return PARALLELS.every((latitude) =>
    MERIDIANS.every((longitude) => {
      const [x, y] = project(longitude, latitude);
      return isSame(x, project(longitude, 0)[0]) && isSame(y, project(0, latitude)[1]);
    }),
  );
}

/** Makes the projection of a map that repeats the world to the left and right, whose longitudes go on. */
function repeated({
  placeOf,
  positionOf,
  worldWidth,
  meters,
}: {
  readonly placeOf: Projection["project"];
  readonly positionOf: Projection["unproject"];
  readonly worldWidth: number;
  readonly meters: number;
}): Projection {
  const [greenwich] = placeOf(0, 0);
  /** How many worlds further a longitude is than where it was put. Along the equator, x is even. */
  const worldsTo = (longitude: number): number =>
    Math.round((greenwich - placeOf(longitude, 0)[0]) / worldWidth + longitude / 360);
  /** Whether that is known without looking for all longitudes of the earth. */
  const isCentered = [-180, -90, 90, 180].every((longitude) => worldsTo(longitude) === 0);

  const project = (longitude: number, latitude: number): Position => {
    const place = placeOf(longitude, latitude);
    const [x, y] = isFinitePosition(place)
      ? place
      : placeOf(longitude, Math.sign(latitude) * HIGHEST);
    const worlds = isCentered && Math.abs(longitude) <= 180 ? 0 : worldsTo(longitude);
    return [x + worlds * worldWidth, y];
  };
  const unproject = (x: number, y: number): Position | undefined => {
    const place = positionOf(x, y);
    if (place === undefined) {
      return undefined;
    }
    const worlds = Math.round((x - project(...place)[0]) / worldWidth);
    return [place[0] + 360 * worlds, place[1]];
  };
  if (isStraight(project, worldWidth)) {
    // Such a map is even along x, so only the latitude has to be asked for.
    const straight = (x: number, y: number): Position | undefined => {
      const place = positionOf(greenwich, y);
      return place && [((x - greenwich) / worldWidth) * 360, place[1]];
    };
    return cylindrical({ project, unproject: straight, meters });
  }
  return curved(
    { project, unproject, meters },
    {
      worldsOf: ([west, , east]) => [
        Math.floor((west - greenwich) / worldWidth + 0.5 + ROUNDING),
        Math.ceil((east - greenwich) / worldWidth - 0.5 - ROUNDING),
      ],
    },
  );
}

const isProjection = (given: Partial<MapProjection>): boolean =>
  typeof given.project === "function" && typeof given.unproject === "function";

/**
 * Makes the projection that this package draws with from one of an application, for `projection` of a
 * `DrawingView`.
 *
 * @example
 * ```ts
 * const arctic = projectionFrom(new Proj4Projection("EPSG:5041"));
 * return drawShapes(shapes, looks, { ...request, projection: arctic }, signal);
 * ```
 *
 * @throws TypeError when it is no projection.
 */
export function projectionFrom(given: MapProjection): Projection {
  if (!isProjection(given)) {
    throw new TypeError("A projection needs the functions project and unproject");
  }
  const { worldWidth, metersPerUnit: meters = worldWidth === 360 ? METERS_PER_DEGREE : 1 } = given;
  const placeOf = (lng: number, lat: number): Position => {
    const { x, y } = given.project({ lat, lng });
    return [x, y];
  };
  const positionOf = (x: number, y: number): Position | undefined => {
    const place = given.unproject({ x, y });
    return place && [place.lng, place.lat];
  };
  return worldWidth === undefined
    ? singleMap({ project: placeOf, unproject: positionOf, meters }, () => given.edge)
    : repeated({ placeOf, positionOf, worldWidth, meters });
}
