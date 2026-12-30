/** Converts the positions of a file to degrees, with a projection of the application. */
import type { BoundingBox } from "@map-worker/core/plugin";
import type { Projection } from "@map-worker/toolkit/drawing";
import { union } from "@map-worker/toolkit/drawing";

/** Where a file is. */
export interface FileArea {
  /** The box around it in degrees, which can be somewhat larger than it is. */
  readonly bbox?: BoundingBox;
  /** Makes a box in degrees one of the file. Nothing when the file has nothing there. */
  readonly toFile: (box: BoundingBox) => BoundingBox | undefined;
}

const EVERYWHERE: BoundingBox = [-Infinity, -Infinity, Infinity, Infinity];
/** What rounding does to a longitude at the edge of the world. */
const ROUNDING = 1e-9;

/** The same longitude from -180 to 180. One of those two stays on its side. */
function onEarth(longitude: number): number {
  return Math.abs(longitude) <= 180 + ROUNDING
    ? Math.max(-180, Math.min(180, longitude))
    : longitude - 360 * Math.round(longitude / 360);
}

/** What two boxes have in common, if anything. */
function common(a: BoundingBox, b: BoundingBox): BoundingBox | undefined {
  const [west, south] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const [east, north] = [Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return west > east || south > north ? undefined : [west, south, east, north];
}

export class Conversion {
  readonly #projection: Projection;
  #hasFailed = false;

  constructor(projection: Projection) {
    this.#projection = projection;
  }

  /** Whether there was a position of the file that has no place on the map. */
  get hasFailed(): boolean {
    return this.#hasFailed;
  }

  /** Gives the degrees of a position. Those of one that has no place are not numbers. */
  readonly project = (x: number, y: number): [number, number] => {
    const place = this.#projection.unproject(x, y);
    if (place === undefined) {
      this.#hasFailed = true;
      return [NaN, NaN];
    }
    return [onEarth(place[0]), place[1]];
  };

  /** @param file - The box that the file states, if any. */
  within(file: BoundingBox | undefined): FileArea {
    if (file === undefined) {
      return { toFile: () => EVERYWHERE };
    }
    const { projectBox, unprojectBox } = this.#projection;
    // The longitudes of a file can go on past 180, and then begin again on the map.
    const all = unprojectBox(file);
    const [west, south, east, north] = all;
    const isAcross = west < -180 - ROUNDING || east > 180 + ROUNDING;
    return {
      bbox: isAcross ? [-180, south, 180, north] : [onEarth(west), south, onEarth(east), north],
      toFile: ([left, bottom, right, top]) =>
        [-360, 0, 360]
          // A projection is only right near the file, so nothing else is converted.
          .map((turn) => common([left + turn, bottom, right + turn, top], all))
          .reduce<BoundingBox | undefined>(
            (found, seen) => (seen === undefined ? found : union(projectBox(seen), found)),
            undefined,
          ),
    };
  }
}
