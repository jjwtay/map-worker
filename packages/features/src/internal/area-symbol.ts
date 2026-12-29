/** An area with dashes, as the symbol of a legend. */
import type { LegendRequest } from "@map-worker/core/plugin";

import type { AreaStyle } from "../drawing-types.js";
import { paintArea } from "./area-paint.js";
import { contextOf } from "./canvas.js";

/**
 * Draws the symbol of a style for a legend: a box, or a line for a style without a filling. All of its
 * edge is in the image.
 *
 * @param style - The style. Its text is not drawn.
 * @param size - The size of the image in its own pixels, as a plugin gets it for a legend.
 */
export function areaSymbol(
  style: AreaStyle,
  { width, height, pixelRatio }: Pick<LegendRequest, "width" | "height" | "pixelRatio">,
): OffscreenCanvas {
  const context = contextOf(width, height);
  const inset = Math.min((style.width / 2 + 1) * pixelRatio, width / 2, height / 2);
  const isArea = style.fillOpacity > 0;
  const path = new Path2D();
  if (isArea) {
    path.rect(inset, inset, width - 2 * inset, height - 2 * inset);
  } else {
    path.moveTo(inset, height / 2);
    path.lineTo(width - inset, height / 2);
  }
  paintArea(context, style, { inside: path, edge: path, isArea }, pixelRatio);
  return context.canvas;
}
