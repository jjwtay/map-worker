/** Boxes of maps on which meridians and parallels are curves, or lines in any direction. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Position, Projection } from "../projection-types.js";
import { union } from "./boxes.js";

const EVERYWHERE: BoundingBox = [-Infinity, -Infinity, Infinity, Infinity];
/** How many positions of a box are converted, in each direction. */
const STEPS = 32;
/** What the edges, as curves, can be outside of those positions: a part of the size of the box. */
const MARGIN = 0.01;

const isInside = ([x, y]: Position, [west, south, east, north]: BoundingBox): boolean =>
  x >= west && x <= east && y >= south && y <= north;

/** The box around another one after converting it. Nothing when a part of that is impossible. */
function boxAfter(
  [west, south, east, north]: BoundingBox,
  convert: (x: number, y: number) => Position | undefined,
): BoundingBox | undefined {
  let box: BoundingBox | undefined;
  for (let i = 0; i <= STEPS; i += 1) {
    for (let j = 0; j <= STEPS; j += 1) {
      const [x, y] =
        convert(west + ((east - west) * i) / STEPS, south + ((north - south) * j) / STEPS) ?? [];
      if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) {
        return undefined;
      }
      box = union([x, y, x, y], box);
    }
  }
  if (box === undefined) {
    return undefined;
  }
  const [x, y] = [MARGIN * (box[2] - box[0]), MARGIN * (box[3] - box[1])];
  return [box[0] - x, box[1] - y, box[2] + x, box[3] + y];
}

/** What is known of a map, for {@link curved}. */
interface Extent {
  /**
   * In which copies of the world a box begins and ends, on a map that repeats it. The one with Greenwich
   * at its own place is 0.
   */
  readonly worldsOf?: (box: BoundingBox) => readonly [first: number, last: number];
  /** All of the map in degrees and in its units, when it ends at a circle. */
  readonly limits?: () => { readonly degrees: BoundingBox; readonly map: BoundingBox } | undefined;
}

/** Makes a projection from how it goes there and back, whose boxes are found by trying. */
export function curved(
  { project, unproject, meters }: Pick<Projection, "project" | "unproject" | "meters">,
  { worldsOf, limits }: Extent,
): Projection {
  /** Whether the line at 180 degrees, where the longitudes begin again, goes through a box. */
  const hasSeam = (box: BoundingBox, south: number, north: number): boolean =>
    Array.from(
      { length: 2 * STEPS + 1 },
      (_, i) => south + ((north - south) * i) / (2 * STEPS),
    ).some((y) => isInside(project(180, y), box) || isInside(project(-180, y), box));

  /** Around a pole are all longitudes, and it is between the positions that were converted. */
  const aroundPoles = (found: BoundingBox, box: BoundingBox): BoundingBox => {
    const degrees = [-90, 90]
      .filter((pole) => isInside(project(0, pole), box))
      .reduce((all, pole) => union(all, [-180, pole, 180, pole]), found);
    const [, south, , north] = degrees;
    return hasSeam(box, south, north) ? [-180, south, 180, north] : degrees;
  };

  const unprojectBox = (box: BoundingBox): BoundingBox => {
    const [first, last] = worldsOf?.(box) ?? [0, 0];
    const world = limits?.()?.degrees ?? ([360 * first - 180, -90, 360 * last + 180, 90] as const);
    const found = boxAfter(box, unproject) ?? world;
    const inWorld: BoundingBox = [
      Math.max(found[0], world[0]),
      Math.max(found[1], world[1]),
      Math.min(found[2], world[2]),
      Math.min(found[3], world[3]),
    ];
    return worldsOf === undefined ? aroundPoles(inWorld, box) : inWorld;
  };
  return {
    project,
    unproject,
    projectBox: (box) => boxAfter(box, project) ?? limits?.()?.map ?? EVERYWHERE,
    unprojectBox,
    isCylindrical: false,
    isRepeated: worldsOf !== undefined,
    meters,
  };
}
