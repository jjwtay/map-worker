/** Shared public types of @map-worker/wms. */
import type {
  DrawOptions,
  FeatureInfoAnswer,
  InfoOptions,
  LayerLabel,
  LegendAnswer,
  MapWorkerError,
} from "@map-worker/core/protocol";
import type {
  GetLegendGraphicOptions as LegendUrlOptions,
  GetMapOptions as UrlOptions,
} from "@wms-ts/request";
import type { Layer } from "@wms-ts/wms130";

/** How long a request can take, and what aborts it. */
interface Limits {
  /**
   * How long the request can take, in milliseconds.
   *
   * @defaultValue That of `wms()`.
   */
  readonly timeoutMs?: number;
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal;
}

/** The options of `getMap`: those of WMS, and what a worker can do besides. */
export interface GetMapOptions
  extends
    Pick<UrlOptions, "layers" | "styles" | "crs" | "bbox" | "time" | "elevation" | "dimensions">,
    Omit<DrawOptions, "bgcolor">,
    Limits {
  /**
   * The color of the background, as `#RRGGBB` or `0xRRGGBB`.
   *
   * @defaultValue White, when `transparent` is `false`.
   */
  readonly bgcolor?: string;
}

/** The answer of `getMap`. */
export interface MapResult<Image extends ImageBitmap | Blob = ImageBitmap> {
  /** The image. Close an `ImageBitmap` when it is not needed any more. */
  readonly image: Image;
  /** Why layers are missing in the image: only when `onLayerError` is `"draw-rest"`. */
  readonly failed: readonly MapWorkerError[];
}

/** The answer of `getLabels`. */
export interface LabelsResult {
  /**
   * The texts of each layer, in the order of the layers: the last are on top. On a map that shows a
   * place several times, each text is there once.
   */
  readonly labels: readonly LayerLabel[];
  /** Why layers could not give their texts: only when `onLayerError` is `"draw-rest"`. */
  readonly failed: readonly MapWorkerError[];
}

/**
 * The options of `getFeatureInfo`: those of the map that is shown, and what to ask about it.
 * What only matters for the image, such as `format`, can stay in it, and is not used.
 */
export interface GetFeatureInfoOptions<Format extends string = string>
  extends GetMapOptions, Pick<InfoOptions<Format>, "queryLayers" | "infoFormat" | "featureCount"> {
  /**
   * The column of the pixel, from 0 at the left. A position between two, as pointer events have,
   * is rounded down.
   */
  readonly i: number;
  /** The row of the pixel, from 0 at the top. It is rounded down as well. */
  readonly j: number;
}

/** The answer of `getFeatureInfo`. */
export interface FeatureInfoResult<Content> {
  /** The layers that have something at the pixel, the topmost first. */
  readonly answers: readonly FeatureInfoAnswer<Content>[];
  /** Why layers could not answer: only when `onLayerError` is `"draw-rest"`. */
  readonly failed: readonly MapWorkerError[];
}

/**
 * The options of `getLegendGraphic`: those of WMS, and what a worker can do besides. The `scale` is
 * the denominator of the scale of the map, and leaves out what is not drawn at it.
 */
export interface GetLegendGraphicOptions
  extends Pick<LegendUrlOptions, "layer" | "style" | "scale">, Limits {
  /**
   * `"image"` gives one image with all of the legend, and `"entries"` the symbols and their titles,
   * for a legend that the page makes itself. WMS only has the first.
   *
   * @defaultValue `"image"`
   */
  readonly output?: "image" | "entries";
  /**
   * The width of a symbol in pixels of the image. A plugin can give another one.
   *
   * @defaultValue 20 times the `pixelRatio`.
   */
  readonly width?: number;
  /**
   * The height of a symbol in pixels of the image. A plugin can give another one.
   *
   * @defaultValue 20 times the `pixelRatio`.
   */
  readonly height?: number;
  /**
   * How much larger than usual to draw, for a screen with more pixels.
   *
   * @defaultValue `1`
   */
  readonly pixelRatio?: number;
  /**
   * The format of the image, such as `image/png`, to get a `Blob`. Only for an image.
   *
   * @defaultValue None: the image is an `ImageBitmap`.
   */
  readonly format?: string;
  /**
   * The color of the background, as `#RRGGBB` or `0xRRGGBB`. Only for an image.
   *
   * @defaultValue None: it is transparent.
   */
  readonly bgcolor?: string;
  /**
   * The color of the text, as `#RRGGBB` or `0xRRGGBB`. Only for an image.
   *
   * @defaultValue Black.
   */
  readonly color?: string;
}

/** The answer of `getLegendGraphic`: one image with all of the legend. */
export interface LegendImage<Image extends ImageBitmap | Blob = ImageBitmap> {
  /** The image. Close an `ImageBitmap` when it is not needed any more. */
  readonly image: Image;
}

/** The answer of `getLegendGraphic` with the `output` `"entries"`. */
export type LegendEntries = LegendAnswer;

/** What only WMS can say about a layer. The rest comes from the plugin. */
export type WmsLayerDetails = Omit<
  Layer,
  | "kind"
  | "Name"
  | "Title"
  | "queryable"
  | "CRS"
  | "Style"
  | "EX_GeographicBoundingBox"
  | "MinScaleDenominator"
  | "MaxScaleDenominator"
  | "Layer"
>;

/** What WMS has to know to offer the layers of a plugin, besides what the plugin says. */
export interface AddLayersOptions {
  /**
   * By the name of a layer, what the capabilities say about it that a plugin does not know, such
   * as `Abstract`, `Dimension` or `Attribution`.
   *
   * @defaultValue `{}`
   */
  readonly capabilities?: Readonly<Record<string, WmsLayerDetails>>;
}
