/** What the two halves of WMTS say to each other. It is not public, and changes together. */
import type {
  BoundingBox,
  DrawAnswer,
  DrawOptions,
  ErrorData,
  InfoAnswer,
  InfoJob,
  OfferedLayers,
} from "@map-worker/core/protocol";
import type { TileGrid } from "@wmts-ts/grid";

import type { AddLayersOptions } from "../types.js";

/** What the server knows about the layers of a plugin. */
export interface LayerDetails extends Pick<AddLayersOptions, "capabilities"> {
  readonly grids: readonly TileGrid[];
}

/** The tiles around one, which are drawn ahead. */
export interface Around {
  /** The `id` of their level. */
  readonly level: string;
  readonly boxes: readonly BoundingBox[];
}

export type WmtsRequest =
  | { readonly type: "getOffered" }
  | {
      readonly type: "getTile";
      readonly grid: string;
      readonly map: DrawOptions;
      readonly around?: Around;
    }
  | { readonly type: "getFeatureInfo"; readonly grid: string; readonly job: InfoJob };

/** What the page makes the capabilities of. */
export interface Offered {
  readonly updateSequence: string;
  readonly offered: readonly OfferedLayers<LayerDetails>[];
}

/** A layer is not in the grid. A server plugin cannot throw an error with a code of its own. */
export interface Refused {
  readonly refused: ErrorData;
}

export type TileAnswer = DrawAnswer | Refused;
export type PixelAnswer = InfoAnswer | Refused;

/** The layers have changed: the only thing that the server says on its own. */
export interface WmtsEvent {
  readonly updateSequence: string;
  /** The numbers of the plugins that WMTS has now. */
  readonly plugins: readonly number[];
}
