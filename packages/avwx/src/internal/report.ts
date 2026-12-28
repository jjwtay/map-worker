import type { FeatureField, FeatureGeometry, FeatureValue } from "@map-worker/core/plugin";
import type { AreaStyle } from "@avwx-ts/symbols";

import type { LabelPlace } from "./label-place.js";

/** A report as a layer keeps it. */
export interface Report {
  /** The same for the same report in the next file. */
  readonly id: string;
  readonly geometry: FeatureGeometry;
  readonly properties: Readonly<Record<string, FeatureValue>>;
  readonly style: AreaStyle;
  readonly label: LabelPlace;
  /** From when it is shown, in milliseconds. Without it, at once. */
  readonly startsAt?: number;
  /** When it is over, in milliseconds. Without it, it stays as long as the files have it. */
  readonly endsAt?: number;
}

/** What a file has. */
export interface ReadReports {
  readonly reports: readonly Report[];
  /** How many reports, or parts of them, could not be read. */
  readonly problems: number;
}

/** What makes a layer of the files of a product. */
export interface ProductReader {
  readonly title: string;
  readonly fields: readonly FeatureField[];
  /** Throws when it is not a file of this product. */
  readonly read: (xml: string) => ReadReports;
}
