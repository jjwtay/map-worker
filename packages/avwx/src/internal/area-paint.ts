import type { AreaStyle } from "@avwx-ts/symbols";

import type { Context } from "./canvas.js";

/** The shape of an area or a line. */
export interface AreaPaths {
  readonly inside: Path2D;
  readonly edge: Path2D;
  /** Whether it has an inside to fill. */
  readonly isArea: boolean;
}

/** Draws the filling of a style, and its edge over it. */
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
