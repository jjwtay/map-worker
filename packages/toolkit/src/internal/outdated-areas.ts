/** Which images a change of some features makes outdated. */
import type { BoundingBox, OutdatedArea } from "@map-worker/core/plugin";

import { union } from "./boxes.js";
import { fromDegrees, projectionOf, WEB_MERCATOR } from "./projection.js";
import { type DrawingView, resolutionOf } from "./view.js";

const MERCATOR = projectionOf({ crs: WEB_MERCATOR });
const [WEST, , EAST] = MERCATOR.projectBox([-180, 0, 180, 0]);
const WORLD = EAST - WEST;

/**
 * Knows which images a change makes outdated, for `invalidate` of the host: those of web mercator where
 * it is, with room for lines and symbols that reach into the images beside it. The core takes all images
 * in other systems as outdated as well.
 *
 * @example
 * ```ts
 * this.#areas.drawn(request); // in `render`
 * for (const area of this.#areas.of(box, reach)) {
 *   this.#host.invalidate({ layer, ...area });
 * }
 * ```
 */
export class OutdatedAreas {
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;
  /** The box around all images. */
  #drawn: BoundingBox | undefined;

  /** Notes that an image is drawn. */
  drawn(view: DrawingView): void {
    if (view.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(view));
      this.#drawn = union(view.bbox, this.#drawn);
    }
  }

  /**
   * Gives the areas of a change: where it is, and the same in all other copies of the world that were
   * drawn, such as past 180 degrees.
   *
   * @param box - The box around it in degrees.
   * @param reach - How far something can be drawn from where it is, in pixels of the page.
   */
  of(box: BoundingBox, reach: number): readonly Pick<OutdatedArea, "crs" | "bbox">[] {
    const [west, south, east, north] = fromDegrees(MERCATOR, box, reach * this.#coarsest);
    const [left, , right] = this.#drawn ?? [west, south, east, north];
    const first = Math.min(0, Math.ceil((left - east) / WORLD));
    const last = Math.max(0, Math.floor((right - west) / WORLD));
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
      .filter((turn) => turn === 0 || (west + turn * WORLD < right && east + turn * WORLD > left))
      .map((turn) => ({
        crs: WEB_MERCATOR,
        bbox: [west + turn * WORLD, south, east + turn * WORLD, north],
      }));
  }
}
