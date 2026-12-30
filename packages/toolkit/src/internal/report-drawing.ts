/** Draws and finds the reports of a layer, wherever it has them from. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Pixel } from "../drawing-types.js";
import type { ReportsToDraw } from "../live-layer-types.js";
import type { DrawnReport, Report } from "../live-types.js";
import { pixelBox } from "./boxes.js";
import { projectionOf, toDegrees } from "./projection.js";
import { CLICK_TOLERANCE } from "./renderer.js";
import { type DrawingView, resolutionOf } from "./view.js";

/** The reports in a box of a map, or that reach into it, and up to `more` pixels of the page from it. */
async function near<R extends Report>(
  { reports, painter }: ReportsToDraw<R>,
  view: DrawingView,
  { bbox, more }: { readonly bbox: BoundingBox; readonly more: number },
  signal: AbortSignal,
): Promise<readonly DrawnReport<R>[]> {
  const margin = (painter.reach() + more) * resolutionOf(view);
  return reports.drawnIn(toDegrees(projectionOf(view), bbox, margin), signal);
}

/**
 * Draws the reports that an image shows, also those beside it that reach into it.
 *
 * @param layer - The reports, such as a `ReportLayer`, and what draws them.
 * @param view - What the plugin is asked for.
 * @param signal - Stops it.
 */
export async function drawReports<R extends Report>(
  layer: ReportsToDraw<R>,
  view: DrawingView,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const drawn = await near(layer, view, { bbox: view.bbox, more: 0 }, signal);
  return layer.painter.draw(drawn, view, signal);
}

/**
 * Finds the reports at a pixel, also a little beside it.
 *
 * @param layer - The reports, such as a `ReportLayer`, and what draws them.
 * @param view - What the plugin is asked for.
 * @param pixel - Where, and how many at most.
 * @param signal - Stops it.
 * @returns Their ids, the topmost first.
 */
export async function reportsAt<R extends Report>(
  layer: ReportsToDraw<R>,
  view: DrawingView,
  pixel: Pixel,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const box = { bbox: pixelBox({ ...view, ...pixel }), more: CLICK_TOLERANCE };
  return layer.painter.idsAt(await near(layer, view, box, signal), view, pixel);
}
