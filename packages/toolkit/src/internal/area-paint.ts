import type { AreaPaths, AreaStyle } from "../drawing-types.js";
import type { Context } from "./canvas.js";

/** Draws the filling of a style, and its edge over it, such as for a legend. It draws no text. */
export function paintArea(
  context: Context,
  { color, width, dashes, fillOpacity }: AreaStyle,
  { inside, edge, isArea }: AreaPaths,
  pixelRatio: number,
): void {
  if (fillOpacity > 0 && isArea) {
    context.globalAlpha = fillOpacity;
    context.fillStyle = color;
    context.fill(inside, "evenodd");
    context.globalAlpha = 1;
  }
  context.strokeStyle = color;
  context.lineWidth = width * pixelRatio;
  context.setLineDash(dashes.map((length) => length * pixelRatio));
  context.stroke(edge);
}
