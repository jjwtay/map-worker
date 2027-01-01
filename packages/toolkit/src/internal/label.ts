/** The texts of areas. */
import type { AreaStyle, Size } from "../drawing-types.js";
import type { Context } from "./canvas.js";

/** Of all texts. */
export const FONT = "600 11px Helvetica, Arial, sans-serif";
/** From one line to the next, in pixels of the page. */
export const LINE = 13;
/** The light edge, which sets the letters off from the map. */
export const HALO = { color: "#ffffff", width: 3 };

let measuring: Context | null | undefined;

/** The size of a text with its edge, in pixels of the page. */
export function labelSize(text: string): Size {
  measuring ??= new OffscreenCanvas(1, 1).getContext("2d");
  const lines = text.split("\n");
  if (measuring === null || text === "") {
    return { width: 0, height: 0 };
  }
  measuring.font = FONT;
  const widths = lines.map((line) => measuring?.measureText(line).width ?? 0);
  return { width: Math.max(...widths) + HALO.width, height: lines.length * LINE + HALO.width };
}

/** Draws a text with its middle at `x` and `y`. */
export function drawLabel(
  context: Context,
  { text, color }: Pick<AreaStyle, "text" | "color">,
  [x, y]: readonly [number, number],
  pixelRatio: number,
): void {
  const lines = text.split("\n");
  context.save();
  context.translate(x, y);
  context.scale(pixelRatio, pixelRatio);
  context.font = FONT;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.strokeStyle = HALO.color;
  context.lineWidth = HALO.width;
  context.lineJoin = "round";
  context.fillStyle = color;
  // The edge of one line must not cover the letters of another.
  for (const draw of ["strokeText", "fillText"] as const) {
    for (const [index, line] of lines.entries()) {
      context[draw](line, 0, (index - (lines.length - 1) / 2) * LINE);
    }
  }
  context.restore();
}
