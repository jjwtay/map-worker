/** Gives the texts of an image as data, for an application that places them on its own. */
import type { LabelSpot, PlacedLabel } from "@map-worker/core/plugin";

import type { Position } from "../projection-types.js";
import type { LabelLayout, MapLabel } from "../label-types.js";
import { pixelsOf } from "./canvas.js";
import { FONT, HALO, LINE } from "./label.js";
import { LabelRooms } from "./label-room.js";
import type { DrawingView } from "./view.js";

/** Finds out whether an image shows something of a text that is at a place. */
function shownIn(view: DrawingView): (label: MapLabel, spot: LabelSpot) => boolean {
  const { width, height, pixelRatio } = view;
  const toPixel = pixelsOf(view);
  // The places beside a symbol all are at the same one.
  let [place, pixel]: [Position | undefined, Position] = [undefined, [0, 0]];
  return ({ size }, { at, x, y }) => {
    if (at !== place) {
      [place, pixel] = [at, toPixel(...at)];
    }
    // Beyond the edge of a map there is no pixel, and nothing is true of it.
    return (
      Math.abs(pixel[0] + x * pixelRatio - width / 2) < (width + size.width * pixelRatio) / 2 &&
      Math.abs(pixel[1] + y * pixelRatio - height / 2) < (height + size.height * pixelRatio) / 2
    );
  };
}

/**
 * Gives the texts of an image as data, for `labels` of a plugin: those that are drawn, and those that
 * have no room beside the others.
 *
 * @param layout - The texts of the whole layer at the scale of the image, and where they go.
 * @param view - What the image shows.
 * @returns The texts with a place that reaches into the image. Those of the images beside it are the
 * same there.
 */
export function labelsIn(
  { labels, scale, spots }: LabelLayout,
  view: DrawingView,
): readonly PlacedLabel[] {
  const isShown = shownIn(view);
  const near = labels.filter(
    (label) => label.text !== "" && label.spots.some((spot) => isShown(label, spot)),
  );
  if (near.length === 0) {
    return [];
  }
  const rooms = new LabelRooms(labels, scale);
  return near.flatMap((label): readonly PlacedLabel[] => {
    const one = rooms.scaled(label);
    const possible = label.spots.filter((spot) => rooms.at(one, spot) !== undefined);
    if (!possible.some((spot) => isShown(label, spot))) {
      return [];
    }
    const { id, text, color, size } = label;
    const spot = spots.get(id);
    return [
      {
        id,
        text,
        font: FONT,
        lineHeight: LINE,
        color,
        halo: HALO,
        size,
        order: one.order,
        spots: possible,
        ...(spot !== undefined && { chosen: possible.indexOf(spot) }),
      },
    ];
  });
}
