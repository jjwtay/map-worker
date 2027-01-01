import type { BoundingBox } from "@map-worker/core/plugin";

import type { Position } from "../projection-types.js";
import { cutLine, cutRing, type Flat } from "./cutting.js";
import { mapEndOf } from "./map-end.js";
import { pixelsAlong } from "./pen.js";
import type { DrawingView } from "./view.js";

type Line = readonly (readonly number[])[];

const boxOf = (line: Line): BoundingBox =>
  line.reduce<BoundingBox>(
    ([west, south, east, north], [x = 0, y = 0]) => [
      Math.min(west, x),
      Math.min(south, y),
      Math.max(east, x),
      Math.max(north, y),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );

const pairsOf = (positions: Flat): Line =>
  Array.from({ length: positions.length / 2 }, (_, index) => [
    positions[2 * index] ?? 0,
    positions[2 * index + 1] ?? 0,
  ]);

/** Options of the function that {@link partsAlong} gives. */
export interface PartsAlongOptions {
  /**
   * Whether the line is a ring of an area, whose inside is meant. Its parts are rings too, which are led
   * along the edge of the map.
   *
   * @defaultValue `false`
   */
  readonly isRing?: boolean;
}

/**
 * Gives the function from a line in degrees to the pixels of its parts that the map can show. Many maps
 * end somewhere, such as one of the earth from space, and a line can go over that edge and come back.
 * Each part is as {@link pixelsAlong} gives it. On maps without an edge, there is always one.
 *
 * @example
 * ```ts
 * const partsOf = partsAlong(view);
 * for (const part of partsOf(ring, { isRing: true })) {
 *   for (const [index, [x, y]] of part.entries()) {
 *     path[index === 0 ? "moveTo" : "lineTo"](x, y);
 *   }
 * }
 * context.fill(path, "evenodd");
 * ```
 */
export function partsAlong(
  view: DrawingView,
): (line: Line, options?: PartsAlongOptions) => readonly (readonly Position[])[] {
  const along = pixelsAlong(view);
  const end = mapEndOf(view);
  return (line, { isRing = false } = {}) => {
    if (end === undefined || !end.isReachedBy(boxOf(line))) {
      return [along(line)];
    }
    const positions = line.flatMap(([x = 0, y = 0]) => [x, y]);
    return (isRing ? cutRing : cutLine)(positions, end.edge).map((part) => along(pairsOf(part)));
  };
}
