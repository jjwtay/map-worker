/**
 * Draws images on the ground. An image is even in degrees, and web mercator is not: it stretches
 * towards the poles. So the image is first drawn on a canvas that is even in degrees, and from
 * there row by row to where each row belongs. On maps where north is not up, it goes from there
 * pixel by pixel.
 */
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  partsAlong,
  pixelsOf,
  projectionOf,
  toDegrees,
} from "@map-worker/toolkit/drawing";

import { canvasOf, type Context } from "./canvas.js";
import { drawCurved } from "./curved-overlay.js";
import { drawBetween, type Point } from "./image-drawing.js";
import type { Picture } from "./images.js";
import type { Corner, Overlay } from "./overlay.js";

/** The part of a view, in whole pixels, that the overlay can be in, and where that is in degrees. */
interface Part {
  readonly x: number;
  readonly y: number;
  readonly columns: number;
  readonly rows: number;
  readonly toX: (longitude: number) => number;
  /** The latitude at the upper edge of a row, which can also be between two. */
  readonly latitudeAt: (row: number) => number;
}

const clamp = (value: number, most: number): number => Math.max(0, Math.min(most, value));

/** Where an overlay is on a map whose parallels are horizontal lines, as the drawing of rows needs it. */
function partOf(view: DrawingView, corners: readonly Corner[]): Part | undefined {
  const { bbox, width, height } = view;
  const [west, south, , north] = bbox;
  const { unproject } = projectionOf(view);
  const toPixel = pixelsOf(view);
  const toX = (longitude: number): number => toPixel(longitude, 0)[0];
  const latitudeAt = (row: number): number => {
    const y = north - (row * (north - south)) / height;
    return unproject(west, y)?.[1] ?? Math.sign(y) * 90;
  };
  const points = corners.map((corner) => toPixel(...corner));
  const all = [points.map(([x]) => x), points.map(([, y]) => y)] as const;
  const x = clamp(Math.floor(Math.min(...all[0])), width);
  const y = clamp(Math.floor(Math.min(...all[1])), height);
  const columns = clamp(Math.ceil(Math.max(...all[0])), width) - x;
  const rows = clamp(Math.ceil(Math.max(...all[1])), height) - y;
  return columns <= 0 || rows <= 0 ? undefined : { x, y, columns, rows, toX, latitudeAt };
}

/** The corners in all places of the map where they can be seen: also once more around the world. */
function copiesOf({ corners }: Overlay, view: DrawingView): readonly (readonly Corner[])[] {
  const projection = projectionOf(view);
  if (!projection.isRepeated) {
    return [corners];
  }
  const [west, , east]: BoundingBox = toDegrees(projection, view.bbox, 0);
  const x = corners.map(([longitude]) => longitude);
  const first = Math.floor((west - Math.max(...x)) / 360) + 1;
  const last = Math.ceil((east - Math.min(...x)) / 360) - 1;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
    const shift = 360 * (first + index);
    return corners.map(([longitude, latitude]) => [longitude + shift, latitude] as const);
  });
}

/** On both sides of 180 degrees it is the same overlay, and one copy of the world draws it there. */
const isDrawnBefore = ({ node }: Overlay, { world }: DrawingView): boolean =>
  world?.isFirst(`overlay ${node}`) === false;

/** Draws an overlay with its image, or with its color when it has none. */
export function drawOverlay(
  context: Context,
  view: DrawingView,
  overlay: Overlay,
  picture: Picture | undefined,
): void {
  if (isDrawnBefore(overlay, view)) {
    return;
  }
  if (!projectionOf(view).isCylindrical) {
    drawCurved(context, view, overlay, picture);
    return;
  }
  for (const corners of copiesOf(overlay, view)) {
    const part = partOf(view, corners);
    if (part === undefined) {
      continue;
    }
    const { x, y, columns, rows, toX, latitudeAt } = part;
    const [top, bottom] = [latitudeAt(y), latitudeAt(y + rows)];
    // As many rows for each degree as the map has where it has the most.
    const degrees = Math.min(top - latitudeAt(y + 1), latitudeAt(y + rows - 1) - bottom);
    const height = Math.max(1, Math.min(4 * rows, Math.ceil((top - bottom) / degrees)));
    const even = canvasOf(columns, height);
    even.imageSmoothingQuality = "high";
    const toRow = (latitude: number): number => ((top - latitude) / (top - bottom)) * height;
    const points = corners.map(([longitude, latitude]): Point => [
      toX(longitude) - x,
      toRow(latitude),
    ]);
    const [sw, se, ne, nw] = points;
    if (picture !== undefined && sw && se && ne && nw) {
      drawBetween(even, picture, [sw, se, ne, nw]);
    } else {
      even.fillStyle = overlay.color;
      even.beginPath();
      points.forEach((point) => even.lineTo(...point));
      even.fill();
    }
    context.save();
    context.globalAlpha = overlay.opacity;
    for (let row = 0; row < rows; row += 1) {
      const from = toRow(latitudeAt(y + row));
      const count = Math.max(toRow(latitudeAt(y + row + 1)) - from, 1e-3);
      context.drawImage(even.canvas, 0, from, columns, count, x, y + row, columns, 1);
    }
    context.restore();
  }
}

/** Whether a line ends where it began. One that goes over the edge of a map does not. */
function isClosed(line: readonly Point[]): boolean {
  const [[x, y] = [0, 0], [endX, endY] = [0, 0]] = [line[0], line.at(-1)];
  return x === endX && y === endY;
}

/** How far the outline reaches out of the area, in pixels of the page. */
export const OUTLINE_REACH = 3;

/** Draws where an overlay is whose image cannot be had. */
export function drawOutline(context: Context, view: DrawingView, overlay: Overlay): void {
  if (isDrawnBefore(overlay, view)) {
    return;
  }
  const partsOf = partsAlong(view);
  const { pixelRatio } = view;
  context.save();
  for (const corners of copiesOf(overlay, view)) {
    context.beginPath();
    for (const part of partsOf([...corners, ...corners.slice(0, 1)])) {
      for (const [index, pixel] of part.entries()) {
        context[index === 0 ? "moveTo" : "lineTo"](...pixel);
      }
      if (isClosed(part)) {
        context.closePath();
      }
    }
    // The white line under the dashes makes them stand out on any map.
    for (const [color, lineWidth, dash] of [
      ["#ffffffcc", 4, []],
      ["#b45309", 2, [8, 6]],
    ] as const) {
      context.strokeStyle = color;
      context.lineWidth = lineWidth * pixelRatio;
      context.setLineDash(dash.map((length) => length * pixelRatio));
      context.stroke();
    }
  }
  context.restore();
}
