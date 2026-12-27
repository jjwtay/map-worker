/** Draws shapes on a canvas, and finds those at a pixel. It does not know where they are from. */
import { type RenderRequest, yieldToMessages } from "@map-worker/core/plugin";

import type { Shape } from "../store-types.js";
import type { FeatureStyle } from "../types.js";
import { type Projection, projectionOf } from "./projection.js";
import { isArea, isPoint, walkWkb } from "./wkb.js";

/** How many shapes to draw before looking whether anybody still waits for them. */
const CHUNK = 1000;
/** How far from a line or an outline a click can be, in pixels of the page. */
const NEAR = 3;

type Path = Pick<CanvasPath, "moveTo" | "lineTo" | "closePath" | "arc">;
type Look = Required<FeatureStyle>;
type View = Pick<RenderRequest, "crs" | "bbox" | "width" | "height" | "pixelRatio">;

export function lookOf({
  fill = "#3388ff66",
  stroke = "#3388ff",
  strokeWidth = 1.5,
  pointRadius = 5,
}: FeatureStyle = {}): Look {
  return { fill, stroke, strokeWidth, pointRadius };
}

/** How far a shape can reach past its geometry, in pixels of the page. */
export function reachOf({ stroke, strokeWidth, pointRadius }: Look): number {
  // One more, for the soft edge.
  return pointRadius + (stroke === "none" ? 0 : strokeWidth / 2) + 1;
}

/** How many units of the map a pixel of the page has. */
export function resolutionOf({ bbox, width, height, pixelRatio }: View): number {
  const [west, south, east, north] = bbox;
  return Math.max((east - west) / width, (north - south) / height) * pixelRatio;
}

/** Makes the function that adds a geometry to a path, in the pixels of an image. */
function tracer(
  { crs, bbox: [west, south, east, north], width, height }: View,
  radius: number,
): (path: Path, wkb: Uint8Array) => void {
  const projection: Projection = projectionOf(crs);
  const [scaleX, scaleY] = [width / (east - west), height / (north - south)];
  const toX = (longitude: number): number => (projection.x(longitude) - west) * scaleX;
  const toY = (latitude: number): number => (north - projection.y(latitude)) * scaleY;
  return (path, wkb) =>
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

/** Draws the shapes, the first at the bottom. */
export async function drawShapes(
  shapes: readonly Shape[],
  look: Look,
  view: View,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const { width, height, pixelRatio } = view;
  const { fill, stroke, strokeWidth, pointRadius } = look;
  const context = contextOf(width, height);
  context.fillStyle = fill;
  context.strokeStyle = stroke;
  context.lineWidth = strokeWidth * pixelRatio;
  const trace = tracer(view, pointRadius * pixelRatio);
  for (const [index, { wkb }] of shapes.entries()) {
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    context.beginPath();
    trace(context, wkb);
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

/** The ids of the shapes at a pixel, the topmost first. */
export function shapesAt(
  shapes: readonly Shape[],
  look: Look,
  view: View,
  { i, j, count }: { readonly i: number; readonly j: number; readonly count: number },
): readonly string[] {
  const { pixelRatio } = view;
  const context = contextOf(1, 1);
  const line = look.stroke === "none" ? 0 : look.strokeWidth;
  context.lineWidth = (line + 2 * NEAR) * pixelRatio;
  const trace = tracer(view, look.pointRadius * pixelRatio);
  const [x, y] = [i + 0.5, j + 0.5];
  const found: string[] = [];
  for (const { id, wkb } of shapes.toReversed()) {
    if (found.length >= count) {
      break;
    }
    const path = new Path2D();
    trace(path, wkb);
    if (
      (hasInside(wkb) && context.isPointInPath(path, x, y, "evenodd")) ||
      context.isPointInStroke(path, x, y)
    ) {
      found.push(id);
    }
  }
  return found;
}

/** How far a click can be from a geometry, in pixels of the page. */
export function clickReachOf(look: Look): number {
  return reachOf(look) + NEAR;
}
