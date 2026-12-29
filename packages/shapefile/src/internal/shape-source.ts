/** Where a layer has its shapes from. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { overlaps } from "@map-worker/toolkit/drawing";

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
  /** The same without reading anything. Nothing when some of them would have to be read. */
  readonly inMemory: (box: BoundingBox) => readonly Prepared[] | undefined;
  readonly dispose: () => void;
}

/** The shapes of a file that is in memory as a whole. */
export function wholeShapes(shapes: readonly Prepared[]): ShapeSource {
  const inMemory = (box: BoundingBox): readonly Prepared[] =>
    shapes.filter((shape) => overlaps(shape.box, box));
  return {
    near: async (box) => inMemory(box),
    inMemory,
    dispose: () => {},
  };
}
