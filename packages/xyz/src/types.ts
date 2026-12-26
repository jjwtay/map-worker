/** Shared public types of @map-worker/xyz. */
import type { DrawOptions } from "@map-worker/core/protocol";

/** The options of `getTile`: which tile, and how to draw it. */
export interface GetTileOptions extends Omit<
  DrawOptions,
  "layers" | "styles" | "crs" | "bbox" | "width" | "height" | "pixelRatio"
> {
  /** The name of the layer. */
  readonly layer: string;
  /** The zoom level: its number, or its `id` in the grid when that is another name. */
  readonly z: number | string;
  /** The column of the tile, from 0 in the west. */
  readonly x: number;
  /** The row of the tile, from 0 in the north. */
  readonly y: number;
  /**
   * The name of the style.
   *
   * @defaultValue The default style of the layer.
   */
  readonly style?: string;
  /**
   * How many pixels of the image there are for one of the page, such as `devicePixelRatio`. The
   * image is this much larger than the tile size of the grid, like `@2x` in the URLs of others.
   *
   * @defaultValue `1`
   */
  readonly pixelRatio?: number;
  /**
   * How long the tile can take, in milliseconds.
   *
   * @defaultValue That of `xyz()`.
   */
  readonly timeoutMs?: number;
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal;
}

/** The layers of a plugin that were added to XYZ. */
export interface XyzLayers {
  /** Takes the layers out of XYZ. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}
