/** Draws areas with the styles of `@avwx-ts/symbols`, and finds those at a pixel. */
import { yieldToMessages } from "@map-worker/core/plugin";
import {
  CLICK_TOLERANCE,
  type DrawingView,
  projectionOf,
  resolutionOf,
  walkWkb,
} from "@map-worker/features/drawing";

import { drawLabel, labelSize } from "./label.js";
import { isAreaGeometry } from "./label-place.js";
import type { DrawnReport } from "./report-layer.js";
import type { Report } from "./report.js";

/** How many areas to draw before looking whether anybody still waits for them. */
const CHUNK = 200;
/** The longitude at which areas are cut. */
const SEAM = 180;

/** From degrees to the pixels of an image. */
function pixelsOf({ crs, bbox: [west, south, east, north], width, height }: DrawingView) {
  const projection = projectionOf(crs);
  return {
    toX: (longitude: number): number => ((projection.x(longitude) - west) * width) / (east - west),
    toY: (latitude: number): number =>
      ((north - projection.y(latitude)) * height) / (north - south),
  };
}

export function contextOf(width: number, height: number): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) {
    throw new Error("the browser gives no canvas to draw on");
  }
  context.lineJoin = "round";
  context.lineCap = "round";
  return context;
}

/** The inside of a report, and its edge, which is not there where only the antimeridian cuts it. */
function pathsOf({ wkb, report }: DrawnReport, view: DrawingView) {
  const { toX, toY } = pixelsOf(view);
  const [inside, edge] = [new Path2D(), new Path2D()];
  const isCut = report.geometry.type === "MultiPolygon";
  let before = 0;
  walkWkb(wkb, {
    // No report with a style of an area is a point.
    point: () => {},
    begin: (longitude, latitude) => {
      const [x, y] = [toX(longitude), toY(latitude)];
      inside.moveTo(x, y);
      edge.moveTo(x, y);
      before = longitude;
    },
    lineTo: (longitude, latitude) => {
      const [x, y] = [toX(longitude), toY(latitude)];
      inside.lineTo(x, y);
      if (isCut && Math.abs(longitude) === SEAM && longitude === before) {
        edge.moveTo(x, y);
      } else {
        edge.lineTo(x, y);
      }
      before = longitude;
    },
    // Rings end where they began, and the round ends of the lines join them.
    close: () => {},
  });
  return { inside, edge };
}

/** How far reports reach past their geometry, in pixels of the page. */
export function reachOf(reports: Iterable<Report>): number {
  let reach = 0;
  for (const { style } of reports) {
    const { width, height } = labelSize(style.text);
    reach = Math.max(reach, style.width / 2, width / 2, height / 2);
  }
  // Edges are smoothed.
  return reach + 1;
}

/** Whether the text of a report has room at the scale of the map, whatever part of it is drawn. */
function hasRoom({ style, label, geometry }: Report, view: DrawingView): boolean {
  const { x, y } = projectionOf(view.crs);
  const [west, south, east, north] = label.box;
  const resolution = resolutionOf(view);
  const [across, up] = [(x(east) - x(west)) / resolution, (y(north) - y(south)) / resolution];
  const { width, height } = labelSize(style.text);
  return isAreaGeometry(geometry) ? width <= across && height <= up : width <= Math.max(across, up);
}

/** Draws reports, the first at the bottom, and all of their texts over them. */
export async function drawAreas(
  reports: readonly DrawnReport[],
  view: DrawingView,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const { width, height, pixelRatio } = view;
  const context = contextOf(width, height);
  for (const [index, drawn] of reports.entries()) {
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    const { style, geometry } = drawn.report;
    const { inside, edge } = pathsOf(drawn, view);
    if (style.fillOpacity > 0 && isAreaGeometry(geometry)) {
      context.globalAlpha = style.fillOpacity;
      context.fillStyle = style.color;
      context.fill(inside, "evenodd");
      context.globalAlpha = 1;
    }
    context.strokeStyle = style.color;
    context.lineWidth = style.width * pixelRatio;
    context.setLineDash(style.dashes.map((length) => length * pixelRatio));
    context.stroke(edge);
  }
  context.setLineDash([]);
  const { toX, toY } = pixelsOf(view);
  for (const { report } of reports) {
    if (hasRoom(report, view)) {
      const [longitude, latitude] = report.label.at;
      drawLabel(context, report.style, [toX(longitude), toY(latitude)], pixelRatio);
    }
  }
  return context.canvas;
}

/** The ids of the reports at a pixel, the topmost first. */
export function areasAt(
  reports: readonly DrawnReport[],
  view: DrawingView,
  { i, j, count }: { readonly i: number; readonly j: number; readonly count: number },
): readonly string[] {
  const context = contextOf(1, 1);
  const [x, y] = [i + 0.5, j + 0.5];
  return reports
    .toReversed()
    .filter((drawn) => {
      const { style, geometry } = drawn.report;
      const { inside, edge } = pathsOf(drawn, view);
      context.lineWidth = (style.width + 2 * CLICK_TOLERANCE) * view.pixelRatio;
      return (
        (isAreaGeometry(geometry) && context.isPointInPath(inside, x, y, "evenodd")) ||
        context.isPointInStroke(edge, x, y)
      );
    })
    .slice(0, count)
    .map(({ report }) => report.id);
}
