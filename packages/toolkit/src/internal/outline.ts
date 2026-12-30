/**
 * The outline of areas. Files cut an area at 180 degrees, and lead it along the edge of the map to a
 * pole that is inside of it. No border is there, so nothing is drawn.
 */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Position } from "../projection-types.js";
import type { Shape } from "../store-types.js";
import { penOf } from "./pen.js";
import { projectionOf, toDegrees } from "./projection.js";
import { type DrawingView, resolutionOf } from "./view.js";
import { type GeometrySink, isArea, walkWkb } from "./wkb.js";

const [SEAM, POLE] = [180, 90];
/** In degrees, which is a tenth of a meter. Some files have the cut a tiny bit beside 180. */
const TOLERANCE = 1e-6;

const isAt = (value: number, edge: number): boolean => Math.abs(Math.abs(value) - edge) < TOLERANCE;

/** How far beside the image an outline can still be seen, for its width, in pixels of the page. */
const ROOM = 100;

/** Whether an edge between two longitudes is along 180 degrees, on one side of it. */
const isAlongSeam = (from: number, to: number): boolean =>
  isAt(from, SEAM) && isAt(to, SEAM) && from * to > 0;

/** Whether a cut can be in a box of degrees. */
export const reachesCut = ([west, south, east, north]: BoundingBox): boolean =>
  west < TOLERANCE - SEAM ||
  east > SEAM - TOLERANCE ||
  south < TOLERANCE - POLE ||
  north > POLE - TOLERANCE;

const NOTHING = { point: () => {}, close: () => {} } as const;

/** Goes through the rings of an area. */
type Walk = (sink: Pick<GeometrySink, "begin" | "lineTo">) => void;
/** From one latitude to a higher one. */
type Range = readonly [south: number, north: number];
type Line = Position[];

/** The edges of a shape along 180 degrees. */
interface Cuts {
  readonly west: Range[];
  readonly east: Range[];
}

/** The parts of a range that are not in any of the others. */
function without(range: Range, others: readonly Range[]): readonly Range[] {
  return others.reduce<readonly Range[]>(
    (left, [south, north]) =>
      left.flatMap(([from, to]): readonly Range[] =>
        [[from, Math.min(to, south)] as const, [Math.max(from, north), to] as const].filter(
          ([low, high]) => high - low > TOLERANCE,
        ),
      ),
    [range],
  );
}

/** Finds the edges along 180 degrees and along the poles, and gives nothing when there are none. */
function cutsOf(walk: Walk): Cuts | undefined {
  const cuts: Cuts = { west: [], east: [] };
  let isCut = false;
  let [lastX, lastY] = [0, 0];
  walk({
    begin: (x, y) => {
      [lastX, lastY] = [x, y];
    },
    lineTo: (x, y) => {
      if (isAlongSeam(lastX, x)) {
        (x < 0 ? cuts.west : cuts.east).push([Math.min(y, lastY), Math.max(y, lastY)]);
        isCut = true;
      } else if (isAt(y, POLE) && isAt(lastY, POLE)) {
        isCut = true;
      }
      [lastX, lastY] = [x, y];
    },
  });
  return isCut ? cuts : undefined;
}

/**
 * Gives the outline of an area as lines in degrees, when it is not simply all of its rings. What is
 * left out is along 180 degrees, where the same area goes on at the other side, and along a pole.
 */
export function outlineOf(walk: Walk): readonly (readonly Position[])[] | undefined {
  const cuts = cutsOf(walk);
  if (cuts === undefined) {
    return undefined;
  }
  const lines: Line[] = [];
  let line: Line = [];
  let last: Position = [0, 0];
  const add = (from: Position, to: Position): void => {
    const [x, y] = line.at(-1) ?? [NaN, NaN];
    if (x !== from[0] || y !== from[1]) {
      line = [from];
      lines.push(line);
    }
    line.push(to);
  };
  walk({
    begin: (x, y) => {
      line = [];
      last = [x, y];
    },
    lineTo: (x, y) => {
      const [lastX, lastY] = last;
      if (isAlongSeam(lastX, x)) {
        const others = x < 0 ? cuts.east : cuts.west;
        for (const [south, north] of without([Math.min(y, lastY), Math.max(y, lastY)], others)) {
          add([x, south], [x, north]);
        }
      } else if (!(isAt(y, POLE) && isAt(lastY, POLE))) {
        add(last, [x, y]);
      }
      last = [x, y];
    },
  });
  return lines;
}

/**
 * Makes the function that gives the path of the outline of a shape in an image, when it is not simply
 * all of its rings.
 */
export function outlinesOf(
  view: DrawingView,
): (shape: Pick<Shape, "wkb" | "outline">) => Path2D | undefined {
  const isNear = reachesCut(toDegrees(projectionOf(view), view.bbox, ROOM * resolutionOf(view)));
  const pen = penOf(view);
  return ({ wkb, outline }) => {
    const path = new Path2D();
    const visit = (x: number, y: number): void => path.lineTo(x, y);
    const begin = (x: number, y: number): void => path.moveTo(...pen.begin(x, y));
    const lineTo = (x: number, y: number): void => pen.lineTo(x, y, visit);
    if (outline !== undefined) {
      walkWkb(outline, { ...NOTHING, begin, lineTo });
      return path;
    }
    const lines =
      isNear && isArea(wkb)
        ? outlineOf((sink) => walkWkb(wkb, { ...NOTHING, ...sink }))
        : undefined;
    for (const line of lines ?? []) {
      for (const [index, [x, y]] of line.entries()) {
        (index === 0 ? begin : lineTo)(x, y);
      }
    }
    return lines && path;
  };
}
