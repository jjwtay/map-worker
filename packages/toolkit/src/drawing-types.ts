/** Public types of areas with a text, for `@map-worker/toolkit/drawing`. */
import type { BoundingBox, FeatureGeometry, PlacedLabel } from "@map-worker/core/plugin";

import type { DrawingView } from "./internal/view.js";
import type { DrawnReport, Report } from "./live-types.js";
import type { Position } from "./projection-types.js";

/** A size in pixels of the page. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The scale of a map. */
export interface Scale extends Pick<DrawingView, "crs" | "projection"> {
  /** How many units of the map a pixel of the page has. */
  readonly resolution: number;
}

/** How an area or a line is drawn. */
export interface AreaStyle {
  /** Of the edge, the filling and the text, as CSS writes it. */
  readonly color: string;
  /** Of the edge, in pixels of the page. */
  readonly width: number;
  /** The lengths of dashes and gaps in pixels of the page, or none for a solid edge. */
  readonly dashes: readonly number[];
  /** From 0 to 1. It is 0 for what is only a line. */
  readonly fillOpacity: number;
  /** A short text for the map, which can have several lines. An empty one is not drawn. */
  readonly text: string;
}

/** The shape of an area or a line, in pixels of the image. */
export interface AreaPaths {
  /** What is filled. */
  readonly inside: Path2D;
  /** What the line follows. */
  readonly edge: Path2D;
  /** Whether it has an inside to fill. */
  readonly isArea: boolean;
}

/** Where a text can go, in degrees. */
export interface LabelPlace {
  /** The best one first. All are in the area, or on the line. */
  readonly places: readonly Position[];
  /** The box around the part that it is in. A text that is larger has no room. */
  readonly box: BoundingBox;
  /** Whether the text is on a line, which it can reach past. */
  readonly isLine: boolean;
}

/** A report that is an area or a line, with a text. */
export interface AreaReport extends Report {
  /** In degrees. */
  readonly geometry: FeatureGeometry;
  /** How it is drawn. */
  readonly style: AreaStyle;
  /** Where its text can go, from `labelPlace`. */
  readonly label: LabelPlace;
}

/** A pixel of an image, and how many reports there are asked for. */
export interface Pixel {
  /** From the left. */
  readonly i: number;
  /** From the top. */
  readonly j: number;
  /** The most reports to give. */
  readonly count: number;
}

/** Draws the reports of a layer, and finds those at a pixel. */
export interface Painter<R extends Report> {
  /** Has these reports from now on: all that are shown, and not only those in an image. */
  readonly show: (reports: Iterable<R>) => void;
  /** How far reports reach past their geometry, in pixels of the page. */
  readonly reach: () => number;
  /** Draws the reports that an image can have, the first at the bottom. With `labels: false` in the view, without texts. */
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
  /** The texts of an image as data. Without it, there are none. */
  readonly labels?: ((view: DrawingView) => readonly PlacedLabel[]) | undefined;
}
