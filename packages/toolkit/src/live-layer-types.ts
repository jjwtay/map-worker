/** Public types of layers with reports, for `@map-worker/toolkit/live`. */
import type { BoundingBox, FeatureSource, PlacedLabel } from "@map-worker/core/plugin";

import type { Painter, Pixel } from "./drawing-types.js";
import type { DrawingView } from "./internal/view.js";
import type { DrawnReport, Report } from "./live-types.js";

/** The reports of a layer, and what draws them. */
export interface ReportsToDraw<R extends Report> {
  /** Gives those that are in a box in degrees, the lowest first, as a `ReportLayer` does. */
  readonly reports: {
    readonly drawnIn: (box: BoundingBox, signal: AbortSignal) => Promise<readonly DrawnReport<R>[]>;
  };
  /** A painter that was told of all reports of the layer. */
  readonly painter: Painter<R>;
}

/** A layer that keeps itself up to date, as `LiveLayers` needs it. */
export interface LiveLayer {
  readonly name: string;
  readonly title: string;
  /** What it shows, for clicks and protocols. */
  readonly store: Pick<FeatureSource, "describe" | "query" | "count">;
  /** Begins to load, and does not wait for it. */
  readonly start: () => void;
  /** Stops loading, for good. */
  readonly stop: () => void;
  /** Loads now. It is done when that is, also when it failed. */
  readonly refresh: () => Promise<void>;
  readonly render: (view: DrawingView, signal: AbortSignal) => Promise<OffscreenCanvas>;
  /** The ids of what is at a pixel, the topmost first. */
  readonly idsAt: (
    view: DrawingView,
    pixel: Pixel,
    signal: AbortSignal,
  ) => Promise<readonly string[]>;
  /** The texts of an image as data, as its painter gives them. Without it, there are none. */
  readonly labels?: ((view: DrawingView) => readonly PlacedLabel[]) | undefined;
}
