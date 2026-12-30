/** Where north is on a map. It is up on most, and not on those of the poles. */
import { pixelsOf } from "./canvas.js";
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./view.js";

/** In degrees, to each side. It is far less than a pixel on most maps, and still a clear direction. */
const STEP = 1e-3;
const POLE = 90;
const FULL = 360;

/**
 * Gives the function from a place in degrees to the direction in which north is there, in degrees and
 * clockwise from up. It is 0 on maps where north is always up, such as `EPSG:3857`.
 *
 * @example
 * ```ts
 * const north = northOf(view);
 * context.rotate(((heading + north(longitude, latitude)) * Math.PI) / 180);
 * ```
 */
export function northOf(view: DrawingView): (longitude: number, latitude: number) => number {
  if (projectionOf(view).isCylindrical) {
    return () => 0;
  }
  const toPixel = pixelsOf(view);
  return (longitude, latitude) => {
    const [toX, toY] = toPixel(longitude, Math.min(latitude + STEP, POLE));
    const [fromX, fromY] = toPixel(longitude, Math.max(latitude - STEP, -POLE));
    const angle = (Math.atan2(toX - fromX, fromY - toY) * 180) / Math.PI;
    // It is not finite where the map shows nothing.
    return Number.isFinite(angle) ? (angle + FULL) % FULL : 0;
  };
}
