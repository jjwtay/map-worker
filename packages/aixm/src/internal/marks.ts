/** Marks what is temporary, in a color that charts do not have. */
import type { FeatureGeometry, LegendRequest } from "@map-worker/core/plugin";
import { contextOf, type DrawingView, pixelsOf } from "@map-worker/toolkit/drawing";

import type { PointReport, ShapeReport } from "./reports.js";

type Context = OffscreenCanvasRenderingContext2D;
type Line = readonly (readonly number[])[];

const COLOR = "#f97316";
/** Of the ring around a symbol, in pixels. */
const RING = 2.5;
/** Of the band along a line. The line can be seen through it. */
const BAND = 7;
const BAND_OPACITY = 0.6;
/** How far a mark goes over the edge of a symbol. */
export const MARK_ROOM = 5;

/** Where a mark is around a symbol, in pixels from its place. */
export function ringOf({ size, anchor }: PointReport): {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
} {
  const { width, height } = size;
  const [x, y] = anchor ?? [width / 2, height / 2];
  return {
    x: width / 2 - x,
    y: height / 2 - y,
    radius: Math.max(width, height) / 2 + MARK_ROOM - RING / 2,
  };
}

function linesOf(geometry: FeatureGeometry): readonly Line[] {
  switch (geometry.type) {
    case "LineString":
      return [geometry.coordinates];
    case "MultiLineString":
    case "Polygon":
      return geometry.coordinates;
    case "MultiPolygon":
      return geometry.coordinates.flat();
    default:
      return [];
  }
}

/** Draws a band along the edges of areas, and along lines. */
export function markShapes(
  context: Context,
  reports: readonly ShapeReport[],
  view: DrawingView,
): void {
  const toPixel = pixelsOf(view);
  context.save();
  context.strokeStyle = COLOR;
  context.lineWidth = BAND * view.pixelRatio;
  context.lineJoin = "round";
  context.globalAlpha = BAND_OPACITY;
  context.setLineDash([]);
  for (const { geometry, isMarked } of reports) {
    if (isMarked) {
      context.beginPath();
      for (const line of linesOf(geometry)) {
        for (const [index, [longitude = 0, latitude = 0]] of line.entries()) {
          const [x, y] = toPixel(longitude, latitude);
          if (index === 0) {
            context.moveTo(x, y);
          } else {
            context.lineTo(x, y);
          }
        }
      }
      context.stroke();
    }
  }
  context.restore();
}

/** Draws rings around symbols. */
export function markSymbols(
  context: Context,
  reports: readonly PointReport[],
  view: DrawingView,
): void {
  const toPixel = pixelsOf(view);
  const { pixelRatio } = view;
  context.save();
  context.strokeStyle = COLOR;
  context.lineWidth = RING * pixelRatio;
  context.setLineDash([]);
  for (const report of reports) {
    if (report.isMarked) {
      const [longitude = 0, latitude = 0] = report.geometry.coordinates;
      const [middleX, middleY] = toPixel(longitude, latitude);
      const { x, y, radius } = ringOf(report);
      context.beginPath();
      context.arc(
        middleX + x * pixelRatio,
        middleY + y * pixelRatio,
        radius * pixelRatio,
        0,
        2 * Math.PI,
      );
      context.stroke();
    }
  }
  context.restore();
}

/** A ring, for the legend. */
export function changeSymbol({ width, height, pixelRatio }: LegendRequest): OffscreenCanvas {
  const context = contextOf(width, height);
  context.strokeStyle = COLOR;
  context.lineWidth = RING * pixelRatio;
  const radius = Math.max(0, Math.min(width, height) / 2 - RING * pixelRatio);
  context.arc(width / 2, height / 2, radius, 0, 2 * Math.PI);
  context.stroke();
  return context.canvas;
}
