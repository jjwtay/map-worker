/** Shared public types of @map-worker/wmts. */
import type { DrawOptions, InfoOptions } from "@map-worker/core/protocol";
import type { Tile, TileGrid } from "@wmts-ts/grid";
import type { CrsOptions } from "@wmts-ts/parser";
import type { Layer } from "@wmts-ts/wmts100";

/** How to draw a tile. */
interface TileOptions extends Omit<
  DrawOptions,
  "layers" | "styles" | "crs" | "bbox" | "width" | "height" | "pixelRatio"
> {
  /**
   * The `id` of the grid that the tile is of.
   *
   * @defaultValue The grid of the layers that were added, when all of them have the same one.
   */
  readonly grid?: string;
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
   * @defaultValue That of `wmts()`.
   */
  readonly timeoutMs?: number;
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal;
}

/** One layer, and how to draw it. */
interface OneLayer extends TileOptions {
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

/** Several layers, and how to draw them. */
interface SeveralLayers extends TileOptions {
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

/**
 * The options of `getTile` for one layer. The tile is `{ z, x, y }`, or `{ level, column, row }` with
 * the `id` of the level in the grid.
 */
export type OneLayerTileOptions = OneLayer & Tile;

/** The options of `getTile` for several layers in one image. The tile is as for one layer. */
export type LayersTileOptions = SeveralLayers & Tile;

/** The options of `getTile`: which tile, of one layer or of several, and how to draw it. */
export type GetTileOptions = OneLayerTileOptions | LayersTileOptions;

/** What to ask about a pixel of a tile. */
interface PixelOptions<Format extends string> extends Pick<
  InfoOptions<Format>,
  "queryLayers" | "infoFormat" | "featureCount"
> {
  /**
   * The column of the pixel, from 0 at the left. It is one of the tile size of the grid, whatever
   * the `pixelRatio`, so take the position on the page. A position between two is fine.
   */
  readonly i: number;
  /** The row of the pixel, from 0 at the top, as `i`. */
  readonly j: number;
}

/**
 * The options of `getFeatureInfo`: those of the tile that is shown, and what to ask about it.
 * What only matters for the image, such as `format`, can stay in it, and is not used.
 */
export type GetFeatureInfoOptions<Format extends string = string> = GetTileOptions &
  PixelOptions<Format>;

/** What only WMTS can say about a layer. The rest comes from the plugin. */
export type WmtsLayerDetails = Omit<
  Layer,
  | "kind"
  | "Identifier"
  | "Title"
  | "BoundingBox"
  | "Style"
  | "Format"
  | "InfoFormat"
  | "TileMatrixSetLink"
  | "DatasetDescriptionSummary"
>;

/** What WMTS has to know to offer the layers of a plugin, besides what the plugin says. */
export interface AddLayersOptions {
  /**
   * The grids that the layers are in. Each layer is in those whose CRS it has. Two that are not
   * the same cannot have the same `id`, also when they are of different plugins.
   *
   * @defaultValue Only `webMercatorQuad` of `@wmts-ts/grid`.
   */
  readonly grids?: readonly TileGrid[];
  /**
   * By the name of a layer, what the capabilities say about it that a plugin does not know, such
   * as `Abstract` or `Dimension`.
   *
   * @defaultValue `{}`
   */
  readonly capabilities?: Readonly<Record<string, WmtsLayerDetails>>;
}

/** The options of `getCapabilities`. */
export interface GetCapabilitiesOptions {
  /**
   * By the name of a coordinate reference system, the order of its axes and its unit. Only those
   * need it that are not of EPSG: WMTS writes the corners and scales of a grid with them.
   *
   * @defaultValue `{}`
   */
  readonly crs?: Readonly<Record<string, CrsOptions>>;
}
