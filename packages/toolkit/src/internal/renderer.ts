/** Draws shapes on a canvas, and finds those at a pixel. It does not know where they are from. */
import { yieldToMessages } from "@map-worker/core/plugin";

import type { Shape } from "../store-types.js";
import { contextOf, pixelsOf } from "./canvas.js";
import type { Look } from "./look.js";
import { partsOnMap } from "./on-map.js";
import { outlinesOf } from "./outline.js";
import { penOf } from "./pen.js";
import type { DrawingView } from "./view.js";
import { isArea, isPoint, walkWkb } from "./wkb.js";

/** How many shapes to draw before looking whether anybody still waits for them. */
const CHUNK = 1000;
/** How far from a line or an outline a click can be, in pixels of the page. */
export const CLICK_TOLERANCE = 3;

type Path = Pick<CanvasPath, "moveTo" | "lineTo" | "closePath" | "arc">;

/** Makes the function that adds a geometry to a path, in the pixels of an image. */
function tracer(view: DrawingView): (path: Path, wkb: Uint8Array, radius: number) => void {
  const toPixel = pixelsOf(view);
  const pen = penOf(view);
  return (path, wkb, radius) => {
    const visit = (x: number, y: number): void => path.lineTo(x, y);
    walkWkb(wkb, {
      point: (longitude, latitude) => {
        const [x, y] = toPixel(longitude, latitude);
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, 2 * Math.PI);
      },
      begin: (longitude, latitude) => path.moveTo(...pen.begin(longitude, latitude)),
      lineTo: (longitude, latitude) => pen.lineTo(longitude, latitude, visit),
      close: () => path.closePath(),
    });
  };
}

const hasInside = (wkb: Uint8Array): boolean => isArea(wkb) || isPoint(wkb);

/**
 * Draws shapes on a new canvas, the first at the bottom. It yields, so that it can be stopped.
 *
 * @param shapes - The shapes, as a store gives them.
 * @param looks - How they look. The `rule` of a shape is the place of its look, or else the first is
 * used. A shape whose look is not there is not drawn.
 * @param view - What to draw. A {@link DrawingView} is a part of each request to a layer plugin.
 * @param signal - Stops it.
 */
export async function drawShapes(
  shapes: readonly Shape[],
  looks: readonly Look[],
  view: DrawingView,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const { width, height, pixelRatio } = view;
  const context = contextOf(width, height);
  const trace = tracer(view);
  const outlineIn = outlinesOf(view);
  const onMap = partsOnMap(view);
  let before: Look | undefined;
  for (const [index, shape] of shapes.entries()) {
    const { rule = 0 } = shape;
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    const look = looks[rule];
    const part = look && onMap(shape);
    if (look === undefined || part === undefined) {
      continue;
    }
    const { wkb } = part;
    const { fill, stroke, strokeWidth, pointRadius } = look;
    if (look !== before) {
      context.fillStyle = fill;
      context.strokeStyle = stroke;
      context.lineWidth = strokeWidth * pixelRatio;
      before = look;
    }
    context.beginPath();
    trace(context, wkb, pointRadius * pixelRatio);
    if (fill !== "none" && hasInside(wkb)) {
      // Whatever the direction of its rings, a hole is a hole.
      context.fill("evenodd");
    }
    if (stroke !== "none" && strokeWidth > 0) {
      const outline = outlineIn(part);
      if (outline === undefined) {
        context.stroke();
      } else {
        context.stroke(outline);
      }
    }
  }
  return context.canvas;
}

/**
 * Gives the ids of the shapes at a pixel, the topmost first.
 *
 * @param shapes - The shapes near the pixel, in the order in which they are drawn.
 * @param looks - How they look, as for {@link drawShapes}.
 * @param view - The image that the pixel is in.
 * @param at - The pixel, from the upper left corner, and how many shapes to give at most.
 */
export function shapesAt(
  shapes: readonly Shape[],
  looks: readonly Look[],
  view: DrawingView,
  { i, j, count }: { readonly i: number; readonly j: number; readonly count: number },
): readonly string[] {
  const { pixelRatio } = view;
  const context = contextOf(1, 1);
  const trace = tracer(view);
  const outlineIn = outlinesOf(view);
  const onMap = partsOnMap(view);
  const [x, y] = [i + 0.5, j + 0.5];
  const found: string[] = [];
  for (const shape of shapes.toReversed()) {
    const { id, rule = 0 } = shape;
    if (found.length >= count) {
      break;
    }
    const look = looks[rule];
    const part = look && onMap(shape);
    if (look === undefined || part === undefined) {
      continue;
    }
    const { wkb } = part;
    const line = look.stroke === "none" ? 0 : look.strokeWidth;
    context.lineWidth = (line + 2 * CLICK_TOLERANCE) * pixelRatio;
    const path = new Path2D();
    trace(path, wkb, look.pointRadius * pixelRatio);
    if (
      (hasInside(wkb) && context.isPointInPath(path, x, y, "evenodd")) ||
      context.isPointInStroke(outlineIn(part) ?? path, x, y)
    ) {
      found.push(id);
    }
  }
  return found;
}
