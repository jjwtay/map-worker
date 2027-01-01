/** Draws areas, and finds those at a pixel. */
import { yieldToMessages } from "@map-worker/core/plugin";

import type { AreaReport, Pixel } from "../drawing-types.js";
import type { DrawnReport } from "../live-types.js";
import { paintArea } from "./area-paint.js";
import { type Context, contextOf } from "./canvas.js";
import { labelSize } from "./label.js";
import { isAreaGeometry } from "./label-place.js";
import { partsOnMap } from "./on-map.js";
import { outlinesOf } from "./outline.js";
import { penOf } from "./pen.js";
import { CLICK_TOLERANCE } from "./renderer.js";
import type { DrawingView } from "./view.js";
import { walkWkb } from "./wkb.js";

/** How many areas to draw before looking whether anybody still waits for them. */
const CHUNK = 200;

/** Makes the function that gives the inside of a report, and its edge, as far as they are on the map. */
function pathsOf(view: DrawingView) {
  const pen = penOf(view);
  const outlineIn = outlinesOf(view);
  const onMap = partsOnMap(view);
  return (report: DrawnReport<AreaReport>): { readonly inside: Path2D; readonly edge: Path2D } => {
    const inside = new Path2D();
    const visit = (x: number, y: number): void => inside.lineTo(x, y);
    const part = onMap(report);
    if (part === undefined) {
      return { inside, edge: inside };
    }
    walkWkb(part.wkb, {
      // No report with a style of an area is a point.
      point: () => {},
      begin: (longitude, latitude) => inside.moveTo(...pen.begin(longitude, latitude)),
      lineTo: (longitude, latitude) => pen.lineTo(longitude, latitude, visit),
      // Rings end where they began, and the round ends of the lines join them.
      close: () => {},
    });
    return { inside, edge: outlineIn(part) ?? inside };
  };
}

/** How far reports reach past their geometry, in pixels of the page. */
export function reachOf(reports: Iterable<AreaReport>): number {
  let reach = 0;
  for (const { style } of reports) {
    const { width, height } = labelSize(style.text);
    reach = Math.max(reach, style.width / 2, width / 2, height / 2);
  }
  // Edges are smoothed.
  return reach + 1;
}

/** Draws reports on a new canvas, the first at the bottom. */
export async function drawAreas(
  reports: readonly DrawnReport<AreaReport>[],
  view: DrawingView,
  signal: AbortSignal,
): Promise<Context> {
  const { width, height, pixelRatio } = view;
  const context = contextOf(width, height);
  const pathsIn = pathsOf(view);
  for (const [index, drawn] of reports.entries()) {
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    const { style, geometry } = drawn.report;
    const paths = { ...pathsIn(drawn), isArea: isAreaGeometry(geometry) };
    paintArea(context, style, paths, pixelRatio);
  }
  context.setLineDash([]);
  return context;
}

/** The ids of the reports at a pixel, the topmost first. */
export function areasAt(
  reports: readonly DrawnReport<AreaReport>[],
  view: DrawingView,
  { i, j, count }: Pixel,
): readonly string[] {
  const context = contextOf(1, 1);
  const pathsIn = pathsOf(view);
  const [x, y] = [i + 0.5, j + 0.5];
  return reports
    .toReversed()
    .filter((drawn) => {
      const { style, geometry } = drawn.report;
      const { inside, edge } = pathsIn(drawn);
      context.lineWidth = (style.width + 2 * CLICK_TOLERANCE) * view.pixelRatio;
      return (
        (style.fillOpacity > 0 &&
          isAreaGeometry(geometry) &&
          context.isPointInPath(inside, x, y, "evenodd")) ||
        context.isPointInStroke(edge, x, y)
      );
    })
    .slice(0, count)
    .map(({ report }) => report.id);
}
