import type { DrawnSymbol } from "../symbol-types.js";
import { contextOf } from "./canvas.js";

const pathOf = (data: string): Path2D => new Path2D(data);

/**
 * Draws a symbol with its top left corner at the origin of a canvas, such as one of `contextOf`, whose
 * lines have round ends and corners.
 */
export function drawSymbol(
  context: OffscreenCanvasRenderingContext2D,
  { marks }: DrawnSymbol,
): void {
  for (const mark of marks) {
    context.save();
    context.transform(...mark.transform);
    context.lineWidth = mark.strokeWidth ?? 0;
    context.strokeStyle = mark.stroke ?? "transparent";
    context.fillStyle = mark.fill ?? "transparent";
    if (mark.type === "text") {
      context.font = mark.font;
      context.textAlign = mark.align;
      context.strokeText(mark.text, mark.x, mark.y);
      context.fillText(mark.text, mark.x, mark.y);
    } else {
      const path = pathOf(mark.data);
      context.setLineDash(mark.dashes ?? []);
      context.fill(path, mark.fillRule);
      context.stroke(path);
    }
    context.restore();
  }
}

/** The image of a symbol, for a screen with `pixelRatio` pixels for each of the page. */
export function imageOf(symbol: DrawnSymbol, pixelRatio: number): OffscreenCanvas {
  const size = (length: number): number => Math.max(1, Math.ceil(length * pixelRatio));
  const context = contextOf(size(symbol.width), size(symbol.height));
  context.scale(pixelRatio, pixelRatio);
  drawSymbol(context, symbol);
  return context.canvas;
}
