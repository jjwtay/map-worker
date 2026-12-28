import type { DrawingView } from "@map-worker/features/drawing";

import type { DrawnReport } from "./report-layer.js";
import type { Report } from "./report.js";

/** A pixel of an image, and how many reports there are asked for. */
export interface Pixel {
  readonly i: number;
  readonly j: number;
  readonly count: number;
}

/** Draws the reports of a layer, and finds those at a pixel. */
export interface Painter<R extends Report> {
  /** Has these reports from now on: all that are shown, and not only those in an image. */
  readonly show: (reports: Iterable<R>) => void;
  /** Has reports that go first when there is no room for all, by their ids. */
  readonly prefer?: (ids: ReadonlySet<string>) => void;
  /** How far reports reach past their geometry, in pixels of the page. */
  readonly reach: () => number;
  /** Draws the reports that an image can have. */
  readonly draw: (
    reports: readonly DrawnReport<R>[],
    view: DrawingView,
    signal: AbortSignal,
  ) => Promise<OffscreenCanvas>;
  /** The ids of the reports at a pixel, the topmost first. */
  readonly idsAt: (
    reports: readonly DrawnReport<R>[],
    view: DrawingView,
    pixel: Pixel,
  ) => readonly string[];
}
