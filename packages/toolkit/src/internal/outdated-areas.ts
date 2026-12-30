/** Which images a change of some features makes outdated. */
import type { AreaInCrs, BoundingBox, OutdatedArea } from "@map-worker/core/plugin";

import type { Projection } from "../projection-types.js";
import { union } from "./boxes.js";
import { fromDegrees, projectionOf, worldWidthOf } from "./projection.js";
import { type DrawingView, resolutionOf } from "./view.js";

/** What was drawn in one coordinate system. */
interface Drawn {
  readonly projection: Projection;
  /** The most units that a pixel of the page had in any image. */
  readonly coarsest: number;
  /** The box around all images. */
  readonly bbox: BoundingBox;
}

/** The box of a change, and the same in all other copies of the world that were drawn. */
function boxesIn(
  { projection, coarsest, bbox }: Drawn,
  box: BoundingBox,
  reach: number,
): readonly BoundingBox[] {
  const [west, south, east, north] = fromDegrees(projection, box, reach * coarsest);
  if (![west, south, east, north].every(Number.isFinite)) {
    // The map cannot show all of it, so nothing is known.
    return [];
  }
  if (!projection.isRepeated) {
    return [[west, south, east, north]];
  }
  const world = worldWidthOf(projection);
  const [left, , right] = bbox;
  const first = Math.min(0, Math.ceil((left - east) / world));
  const last = Math.max(0, Math.floor((right - west) / world));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * world)
    .filter((shift) => shift === 0 || (west + shift < right && east + shift > left))
    .map((shift) => [west + shift, south, east + shift, north]);
}

/**
 * Knows which images a change makes outdated, for `invalidate` of the host: those where it is, in each
 * coordinate system that was drawn, with room for lines and symbols that reach into the images beside
 * it. The core takes all images in other systems as outdated.
 *
 * @example
 * ```ts
 * this.#areas.drawn(view); // in `render`
 * this.#host.invalidate({ layer, ...this.#areas.of(box, reach) });
 * ```
 */
export class OutdatedAreas {
  readonly #systems = new Map<string, Drawn>();

  /** Notes that an image is drawn. */
  drawn(view: DrawingView): void {
    const { crs } = view;
    const { coarsest = 0, bbox } = this.#systems.get(crs) ?? {};
    this.#systems.set(crs, {
      projection: projectionOf(view),
      coarsest: Math.max(coarsest, resolutionOf(view)),
      bbox: union(view.bbox, bbox),
    });
  }

  /**
   * Gives the areas of a change in all systems that were drawn. Without any, all of the layer is
   * outdated.
   *
   * @param box - The box around it in degrees.
   * @param reach - How far something can be drawn from where it is, in pixels of the page.
   */
  of(box: BoundingBox, reach: number): Pick<OutdatedArea, "areas"> {
    const areas = Array.from(this.#systems).flatMap(([crs, drawn]): readonly AreaInCrs[] =>
      boxesIn(drawn, box, reach).map((bbox) => ({ crs, bbox })),
    );
    return areas.length === 0 ? {} : { areas };
  }
}
