/** Draws shapes on a canvas, and finds those at a pixel. It does not know where they are from. */
import { type RenderRequest, yieldToMessages } from "@map-worker/core/plugin";

import type { Shape } from "../store-types.js";
import type { Look } from "./look.js";
import { type Projection, projectionOf } from "./projection.js";
import { isArea, isPoint, walkWkb } from "./wkb.js";

/** How many shapes to draw before looking whether anybody still waits for them. */
const CHUNK = 1000;
/** How far from a line or an outline a click can be, in pixels of the page. */
export const CLICK_TOLERANCE = 3;

type Path = Pick<CanvasPath, "moveTo" | "lineTo" | "closePath" | "arc">;
/** What is drawn: the part of a request that says where and how large. */
export type DrawingView = Pick<RenderRequest, "crs" | "bbox" | "width" | "height" | "pixelRatio">;

/** How many units of the map a pixel of the page has. */
export function resolutionOf({ bbox, width, height, pixelRatio }: DrawingView): number {
  const [west, south, east, north] = bbox;
  return Math.max((east - west) / width, (north - south) / height) * pixelRatio;
}

/** Makes the function that adds a geometry to a path, in the pixels of an image. */
function tracer({
  crs,
  bbox: [west, south, east, north],
  width,
  height,
}: DrawingView): (path: Path, wkb: Uint8Array, radius: number) => void {
  const projection: Projection = projectionOf(crs);
  const [scaleX, scaleY] = [width / (east - west), height / (north - south)];
  const toX = (longitude: number): number => (projection.x(longitude) - west) * scaleX;
  const toY = (latitude: number): number => (north - projection.y(latitude)) * scaleY;
  return (path, wkb, radius) =>
    walkWkb(wkb, {
      point: (longitude, latitude) => {
        const [x, y] = [toX(longitude), toY(latitude)];
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, 2 * Math.PI);
      },
      begin: (longitude, latitude) => path.moveTo(toX(longitude), toY(latitude)),
      lineTo: (longitude, latitude) => path.lineTo(toX(longitude), toY(latitude)),
      close: () => path.closePath(),
    });
}

function contextOf(width: number, height: number): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) {
    throw new Error("the browser gives no canvas to draw on");
  }
  context.lineJoin = "round";
  context.lineCap = "round";
  return context;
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
  let before: Look | undefined;
  for (const [index, { wkb, rule = 0 }] of shapes.entries()) {
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    const look = looks[rule];
    if (look === undefined) {
      continue;
    }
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
      context.stroke();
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
  const [x, y] = [i + 0.5, j + 0.5];
  const found: string[] = [];
  for (const { id, wkb, rule = 0 } of shapes.toReversed()) {
    if (found.length >= count) {
      break;
    }
    const look = looks[rule];
    if (look === undefined) {
      continue;
    }
    const line = look.stroke === "none" ? 0 : look.strokeWidth;
    context.lineWidth = (line + 2 * CLICK_TOLERANCE) * pixelRatio;
    const path = new Path2D();
    trace(path, wkb, look.pointRadius * pixelRatio);
    if (
      (hasInside(wkb) && context.isPointInPath(path, x, y, "evenodd")) ||
      context.isPointInStroke(path, x, y)
    ) {
      found.push(id);
    }
  }
  return found;
}
