/** Shared public types of @map-worker/xyz. */
import type { DrawOptions } from "@map-worker/core/protocol";

/** Which tile it is, and how to draw it. */
interface TileOptions extends Omit<
  DrawOptions,
  "layers" | "styles" | "crs" | "bbox" | "width" | "height" | "pixelRatio"
> {
  /** The zoom level: its number, or its `id` in the grid when that is another name. */
  readonly z: number | string;
  /** The column of the tile, from 0 in the west. */
  readonly x: number;
  /** The row of the tile, from 0 in the north. */
  readonly y: number;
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

/** The options of `getTile` for one layer. */
export interface OneLayerTileOptions extends TileOptions {
  /** The name of the layer. */
  readonly layer: string;
  /**
   * The name of the style.
   *
   * @defaultValue The default style of the layer.
   */
  readonly style?: string;
  readonly layers?: never;
  readonly styles?: never;
}

/** The options of `getTile` for several layers in one image. */
export interface LayersTileOptions extends TileOptions {
  /** The names of the layers, the first at the bottom. */
  readonly layers: readonly string[];
  /**
   * The name of a style for each layer. An empty one is the default style.
   *
   * @defaultValue The default style of each layer.
   */
  readonly styles?: readonly string[];
  readonly layer?: never;
  readonly style?: never;
}

/** The options of `getTile`: which tile, of one layer or of several, and how to draw it. */
export type GetTileOptions = OneLayerTileOptions | LayersTileOptions;

/** The layers of a plugin that were added to XYZ. */
export interface XyzLayers {
  /** Takes the layers out of XYZ. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}
