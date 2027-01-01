/** Public types of texts on a map, for `@map-worker/toolkit/drawing`. */
import type { BoundingBox, LabelSpot } from "@map-worker/core/plugin";

import type { Scale, Size } from "./drawing-types.js";
import type { Position } from "./projection-types.js";

/** A symbol on the map, for its room and that of its text. */
export interface LabeledSymbol {
  /** In degrees. */
  readonly at: Position;
  /** Where its image is, in pixels of the page from the place: left, top, right and bottom. */
  readonly box: readonly [left: number, top: number, right: number, bottom: number];
}

/** The area or the line that a text belongs to. */
export interface LabelRoom {
  /** The box around it, in degrees. A text that is larger has no room. */
  readonly box: BoundingBox;
  /** Whether it is a line, which a text can reach past. */
  readonly isLine: boolean;
}

/** A text that wants a place on the map. `areaLabel` and `symbolLabel` make it. */
export interface MapLabel {
  /** That of the report. */
  readonly id: string;
  /** It can have several lines. An empty one is not drawn, but its symbol still needs its room. */
  readonly text: string;
  /** Of the letters, as CSS writes it. */
  readonly color: string;
  /** The size of the text, in pixels of the page. */
  readonly size: Size;
  /** The lower goes first. Without it, the one with less room does, since it has the fewest places. */
  readonly order?: number;
  /** Where it can go, the best first. */
  readonly spots: readonly LabelSpot[];
  /** Its symbol, which no text covers. */
  readonly symbol?: LabeledSymbol;
  /** Its area or line. */
  readonly room?: LabelRoom;
}

/** Where texts go, by their ids. One without room is not there. */
export type LabelSpots = ReadonlyMap<string, LabelSpot>;

/** The texts of a layer at a scale. */
export interface LabelLayout {
  /** Those of **all** reports, and not only of those in an image. */
  readonly labels: readonly MapLabel[];
  /** The scale, just as `placeLabels` had it. */
  readonly scale: Scale;
  /** What `placeLabels` gave for these two. */
  readonly spots: LabelSpots;
}
