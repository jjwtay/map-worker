/** What the page asks the server for. It is not public, and both change together. */
import type { BoundingBox, DrawOptions } from "@map-worker/core/protocol";

/** The tiles around one, which are drawn ahead. */
export interface Around {
  /** The `id` of their level. */
  readonly level: string;
  readonly boxes: readonly BoundingBox[];
}

export interface TileRequest {
  readonly map: DrawOptions;
  readonly around?: Around;
}
