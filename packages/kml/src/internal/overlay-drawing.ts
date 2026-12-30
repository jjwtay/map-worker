/**
 * Draws images on the ground. An image is even in degrees, and web mercator is not: it stretches
 * towards the poles. So the image is first drawn on a canvas that is even in degrees, and from
 * there row by row to where each row belongs.
 */
import type { BoundingBox } from "@map-worker/core/plugin";
import { type DrawingView, pixelsOf, projectionOf, toDegrees } from "@map-worker/toolkit/drawing";

import type { Picture } from "./images.js";
import type { Corner, Overlay } from "./overlay.js";

export type Context = OffscreenCanvasRenderingContext2D;
type Point = readonly [x: number, y: number];

/** The most parts in each direction that an image is cut into when its area is no parallelogram. */
const MOST_CELLS = 32;

export function canvasOf(
  width: number,
  height: number,
  settings?: CanvasRenderingContext2DSettings,
): Context {
  const context = new OffscreenCanvas(width, height).getContext("2d", settings);
  if (context === null) {
    throw new Error("The browser gives no canvas to draw on");
  }
  return context;
}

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

/** Draws a part of an image so that its corners are at three points: a parallelogram. */
function drawSkewed(
  context: Context,
  picture: Picture,
  [left, top, width, height]: readonly [number, number, number, number],
  { nw, ne, sw }: { readonly nw: Point; readonly ne: Point; readonly sw: Point },
  more: number,
): void {
  const [a, b] = [(ne[0] - nw[0]) / width, (ne[1] - nw[1]) / width];
  const [c, d] = [(sw[0] - nw[0]) / height, (sw[1] - nw[1]) / height];
  const area = a * d - b * c;
  if (area === 0 || !Number.isFinite(area)) {
    return;
  }
  // Only what can be seen is drawn: far zoomed in, the whole image would be too large to be exact.
  const { width: canvasWidth, height: canvasHeight } = context.canvas;
  const seen = [
    [0, 0],
    [canvasWidth, 0],
    [0, canvasHeight],
    [canvasWidth, canvasHeight],
  ].map(([x = 0, y = 0]) => {
    const [dx, dy] = [x - nw[0], y - nw[1]];
    return [(d * dx - c * dy) / area, (a * dy - b * dx) / area] as const;
  });
  const range = (axis: 0 | 1, size: number, step: number): readonly [number, number] => {
    const values = seen.map((point) => point[axis]);
    const extra = more / Math.max(step, Number.EPSILON);
    return [
      Math.max(0, Math.floor(Math.min(...values)) - 2),
      Math.min(size + extra, Math.ceil(Math.max(...values)) + 2),
    ];
  };
  const [u0, u1] = range(0, width, Math.hypot(a, b));
  const [v0, v1] = range(1, height, Math.hypot(c, d));
  // A cell can go a little over its edge, but not over that of the image.
  const right = Math.min(u1, picture.width - left);
  const bottom = Math.min(v1, picture.height - top);
  if (right <= u0 || bottom <= v0) {
    return;
  }
  context.setTransform(a, b, c, d, nw[0] + a * u0 + c * v0, nw[1] + b * u0 + d * v0);
  const [w, h] = [right - u0, bottom - v0];
  context.drawImage(picture, left + u0, top + v0, w, h, 0, 0, w, h);
  context.resetTransform();
}

/** Draws an image between four points, from the lower left one counterclockwise. */
function drawBetween(
  context: Context,
  picture: Picture,
  [sw, se, ne, nw]: readonly [Point, Point, Point, Point],
): void {
  const { width, height } = picture;
  // How far the area is from a parallelogram, which can be drawn in one go.
  const bent = Math.hypot(sw[0] + ne[0] - se[0] - nw[0], sw[1] + ne[1] - se[1] - nw[1]);
  if (bent < 0.5) {
    drawSkewed(context, picture, [0, 0, width, height], { nw, ne, sw }, 0);
    return;
  }
  const cells = Math.max(2, Math.min(MOST_CELLS, Math.ceil(Math.sqrt(bent))));
  const at = (u: number, v: number): Point => {
    const between = (axis: 0 | 1): number =>
      (1 - v) * ((1 - u) * nw[axis] + u * ne[axis]) + v * ((1 - u) * sw[axis] + u * se[axis]);
    return [between(0), between(1)];
  };
  const [w, h] = [width / cells, height / cells];
  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const [u, v] = [column / cells, row / cells];
      const corners = { nw: at(u, v), ne: at(u + 1 / cells, v), sw: at(u, v + 1 / cells) };
      drawSkewed(context, picture, [column * w, row * h, w, h], corners, 1.5);
    }
  }
}

/** The corners in all places of the map where they can be seen: also once more around the world. */
function copiesOf({ corners, node }: Overlay, view: DrawingView): readonly (readonly Corner[])[] {
  // On both sides of 180 degrees it is the same overlay, and one copy of the world draws it there.
  if (view.world?.isFirst(`overlay ${node}`) === false) {
    return [];
  }
  const [west, , east]: BoundingBox = toDegrees(projectionOf(view), view.bbox, 0);
  const x = corners.map(([longitude]) => longitude);
  const first = Math.floor((west - Math.max(...x)) / 360) + 1;
  const last = Math.ceil((east - Math.min(...x)) / 360) - 1;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
    const shift = 360 * (first + index);
    return corners.map(([longitude, latitude]) => [longitude + shift, latitude] as const);
  });
}

/** Draws an overlay with its image, or with its color when it has none. */
export function drawOverlay(
  context: Context,
  view: DrawingView,
  overlay: Overlay,
  picture: Picture | undefined,
): void {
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

/** How far the outline reaches out of the area, in pixels of the page. */
export const OUTLINE_REACH = 3;

/** Draws where an overlay is whose image cannot be had. */
export function drawOutline(context: Context, view: DrawingView, overlay: Overlay): void {
  const toPixel = pixelsOf(view);
  const { pixelRatio } = view;
  context.save();
  for (const corners of copiesOf(overlay, view)) {
    context.beginPath();
    for (const corner of corners) {
      context.lineTo(...toPixel(...corner));
    }
    context.closePath();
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
