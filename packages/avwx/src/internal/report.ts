import type { AreaStyle, MapSymbol } from "@avwx-ts/symbols";
import type { FeatureGeometry, FeatureValue } from "@map-worker/core/plugin";

import type { LabelPlace } from "./label-place.js";
import type { Size } from "./thinning.js";

/** A report as a layer keeps it. */
export interface Report {
  /** The same for the same report in the next file. Two can have it when one ends as the other begins. */
  readonly id: string;
  readonly geometry: FeatureGeometry;
  readonly properties: Readonly<Record<string, FeatureValue>>;
  /** From when it is shown, in milliseconds. Without it, at once. */
  readonly startsAt?: number;
  /** When it is over, in milliseconds. Without it, it stays as long as the files have it. */
  readonly endsAt?: number;
}

/** A report that is an area or a line. */
export interface AreaReport extends Report {
  readonly style: AreaStyle;
  readonly label: LabelPlace;
}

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
