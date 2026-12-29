/** Where a layer has its shapes from. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps } from "./boxes.js";
import type { Prepared } from "./prepare.js";

export interface ShapeSource {
  /**
   * The shapes that touch a box in degrees, in the order of the file.
   *
   * @param isAhead - Whether nobody waits for them yet.
   */
  readonly near: (
    box: BoundingBox,
    signal: AbortSignal,
    isAhead: boolean,
  ) => Promise<readonly Prepared[]>;
  readonly dispose: () => void;
}

/** The shapes of a file that is in memory as a whole. */
export function wholeShapes(shapes: readonly Prepared[]): ShapeSource {
  return {
    near: async (box) => shapes.filter((shape) => overlaps(shape.box, box)),
    dispose: () => {},
  };
}
