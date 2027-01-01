import type { LabelSpots, MapLabel } from "../label-types.js";
import { type Context, pixelsOf } from "./canvas.js";
import { drawLabel } from "./label.js";
import type { DrawingView } from "./view.js";

/**
 * Draws the texts of an image that have a place, the first at the bottom. It draws none when the image
 * has to be without them.
 *
 * @param context - The image, which has all else already.
 * @param labels - The texts of what the image shows, also of what is beside it and reaches into it.
 * @param spots - Where they go, from `placeLabels`.
 * @param view - What the image shows.
 */
export function drawLabels(
  context: Context,
  labels: Iterable<Pick<MapLabel, "id" | "text" | "color">>,
  spots: LabelSpots,
  view: DrawingView,
): void {
  const { pixelRatio, labels: isWanted = true } = view;
  if (!isWanted) {
    return;
  }
  const toPixel = pixelsOf(view);
  for (const label of labels) {
    const spot = spots.get(label.id);
    if (spot !== undefined) {
      const [left, top] = toPixel(...spot.at);
      drawLabel(
        context,
        label,
        [left + spot.x * pixelRatio, top + spot.y * pixelRatio],
        pixelRatio,
      );
    }
  }
}
