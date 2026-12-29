import type { MapSymbol } from "@avwx-ts/symbols";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import type { Size } from "@map-worker/features/drawing";
import type { Report } from "@map-worker/features/live";

/** A report that is a symbol at a place. */
export interface SymbolReport extends Report {
  readonly geometry: Extract<FeatureGeometry, { readonly type: "Point" }>;
  /** The size of the symbol, whose middle is at the place. */
  readonly size: Size;
  readonly symbol: () => MapSymbol;
  /** The same for the same image. Without it, the image is of no other report, and is not kept. */
  readonly imageKey?: string;
  /** The higher one is drawn over the lower one. */
  readonly rank: number;
  /** When it was seen, in milliseconds. Of the same rank, the later one is on top. */
  readonly time: number;
}

/** What a file has. */
export interface ReadReports<R extends Report> {
  readonly reports: readonly R[];
  /** How many reports, or parts of them, could not be read. */
  readonly problems: number;
}
