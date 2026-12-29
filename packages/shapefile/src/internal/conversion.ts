/** Uses the function of an application that converts between the system of a file and degrees. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";

import type { ShapefileConversion } from "../types.js";

/** Where a file is. */
export interface FileArea {
  /** The box around it in degrees, which can be somewhat larger than it is. */
  readonly bbox?: BoundingBox;
  /** Makes a box in degrees one of the file. Nothing when the file has nothing there. */
  readonly toFile: (box: BoundingBox) => BoundingBox | undefined;
}

type Position = readonly [x: number, y: number];

const EVERYWHERE: BoundingBox = [-Infinity, -Infinity, Infinity, Infinity];
const WORLD: BoundingBox = [-180, -90, 180, 90];
const NOWHERE: Position = [NaN, NaN];
/** How many positions of a box are converted, in each direction. */
const STEPS = 32;
/** What the edges, as curves, can be outside of those positions: a part of the size of the box. */
const MARGIN = 0.01;

const isInside = ([x, y]: Position, [west, south, east, north]: BoundingBox): boolean =>
  x >= west && x <= east && y >= south && y <= north;

function converted(convert: (position: number[]) => readonly number[], x: number, y: number) {
  try {
    const [a = NaN, b = NaN] = convert([x, y]);
    return Number.isFinite(a) && Number.isFinite(b) ? ([a, b] as const) : NOWHERE;
  } catch {
    // As proj4 does for what is outside of a projection.
    return NOWHERE;
  }
}

/** The box around another one after converting it. Nothing when a part of that is impossible. */
function boxAfter(
  [west, south, east, north]: BoundingBox,
  convert: (x: number, y: number) => Position,
): BoundingBox | undefined {
  let box: BoundingBox | undefined;
  for (let i = 0; i <= STEPS; i += 1) {
    for (let j = 0; j <= STEPS; j += 1) {
      const [x, y] = convert(
        west + ((east - west) * i) / STEPS,
        south + ((north - south) * j) / STEPS,
      );
      if (Number.isNaN(x)) {
        return undefined;
      }
      box = box === undefined ? [x, y, x, y] : union(box, [x, y, x, y]);
    }
  }
  if (box === undefined) {
    return undefined;
  }
  const [x, y] = [MARGIN * (box[2] - box[0]), MARGIN * (box[3] - box[1])];
  return [box[0] - x, box[1] - y, box[2] + x, box[3] + y];
}

const both = (a: BoundingBox, b: BoundingBox): BoundingBox => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

export class Conversion {
  readonly #conversion: ShapefileConversion;
  #hasFailed = false;

  constructor(conversion: ShapefileConversion) {
    this.#conversion = conversion;
  }

  /** Whether there was a position of the file that has no place on the map. */
  get hasFailed(): boolean {
    return this.#hasFailed;
  }

  /** Gives the degrees of a position. Those of one that has no place are not numbers. */
  readonly project = (x: number, y: number): [number, number] => {
    const [longitude, latitude] = this.#toDegrees(x, y);
    this.#hasFailed ||= Number.isNaN(longitude);
    return [longitude, latitude];
  };

  /** @param file - The box that the file states, if any. */
  within(file: BoundingBox | undefined): FileArea {
    if (file === undefined) {
      return { toFile: () => EVERYWHERE };
    }
    const bbox = this.#degreesOf(file);
    return {
      bbox,
      toFile: (box) => {
        // A projection is only right near the file, so nothing else is converted.
        const seen = both(box, bbox);
        return seen[0] > seen[2] || seen[1] > seen[3]
          ? undefined
          : (boxAfter(seen, this.#toFile) ?? EVERYWHERE);
      },
    };
  }

  readonly #toFile = (x: number, y: number): Position =>
    converted((position) => this.#conversion.inverse(position), x, y);

  readonly #toDegrees = (x: number, y: number): Position => {
    const [longitude, latitude] = converted((position) => this.#conversion.forward(position), x, y);
    return Math.abs(longitude) > 180
      ? [longitude - 360 * Math.round(longitude / 360), latitude]
      : [longitude, latitude];
  };

  #degreesOf(file: BoundingBox): BoundingBox {
    let box = both(boxAfter(file, this.#toDegrees) ?? WORLD, WORLD);
    // Around a pole are all longitudes, and it is between the positions that were converted.
    for (const pole of [-90, 90]) {
      if (isInside(this.#toFile(0, pole), file)) {
        box = union(box, [-180, pole, 180, pole]);
      }
    }
    const [, south, , north] = box;
    const isAcross = Array.from(
      { length: 2 * STEPS + 1 },
      (_, i) => south + ((north - south) * i) / (2 * STEPS),
    ).some((y) => isInside(this.#toFile(180, y), file) || isInside(this.#toFile(-180, y), file));
    return isAcross ? [-180, south, 180, north] : box;
  }
}
