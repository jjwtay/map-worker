import type { Projection } from "../projection-types.js";

export const RADIUS = 6_378_137;
export const RADIANS = Math.PI / 180;
/** How many meters a degree has at the equator. */
export const METERS_PER_DEGREE = RADIUS * RADIANS;
/** The poles are infinitely far away on some maps, and this is far outside of every map. */
export const HIGHEST = 89.99;

/** The latitude of the end of a map in the direction of a pole. */
const pole = (y: number, equator: number): number => (y < equator ? -90 : 90);

/** Makes a projection that repeats the world, and whose boxes are boxes in degrees too. */
export function cylindrical({
  project,
  unproject,
  meters,
}: Pick<Projection, "project" | "unproject" | "meters">): Projection {
  const [middle, equator] = project(0, 0);
  const longitudeAt = (x: number): number =>
    unproject(x, equator)?.[0] ?? (x < middle ? -180 : 180);
  const latitudeAt = (y: number): number => unproject(middle, y)?.[1] ?? pole(y, equator);
  return {
    project,
    unproject,
    projectBox: ([west, south, east, north]) => [...project(west, south), ...project(east, north)],
    unprojectBox: ([west, south, east, north]) => [
      longitudeAt(west),
      latitudeAt(south),
      longitudeAt(east),
      latitudeAt(north),
    ],
    isCylindrical: true,
    isRepeated: true,
    meters,
  };
}
