/** Makes the shapes of a file ready to be drawn. */
import {
  type PreparedShape,
  prepareShape,
  type ShapePositions,
} from "@map-worker/features/drawing";
import type { Shape } from "@shapefile-ts/parser";

import { surfacesOf } from "./surfaces.js";

/** A shape that is ready to be drawn, in degrees. */
export interface Prepared extends PreparedShape {
  /** The number of its record. A multipatch has several shapes with the same. */
  readonly number: number;
}

function prepared(
  number: number,
  kind: Prepared["kind"],
  positions: ShapePositions,
  canCrossSeam: boolean,
): readonly Prepared[] {
  const shape = prepareShape(kind, positions, { canCrossSeam });
  return shape === undefined ? [] : [{ number, ...shape }];
}

const ONE_PART = Uint32Array.of(0);

/**
 * Gives what to draw for the shape of a record.
 *
 * @param isConverted - Whether it is from another system, in which it can cross 180 degrees.
 */
export function prepare(number: number, shape: Shape, isConverted = false): readonly Prepared[] {
  switch (shape.type) {
    case "point": {
      const positions = Float64Array.of(shape.x, shape.y);
      return prepared(number, "point", { positions, parts: ONE_PART }, isConverted);
    }
    case "multipoint":
      return prepared(
        number,
        "point",
        { positions: shape.positions, parts: ONE_PART },
        isConverted,
      );
    case "polyline":
      return prepared(number, "line", shape, isConverted);
    case "polygon":
      return prepared(number, "area", shape, isConverted);
    case "multipatch":
      return surfacesOf(shape).flatMap((surface) => prepared(number, "area", surface, isConverted));
  }
}
