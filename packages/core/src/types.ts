/** Shared public types of @map-worker/core. */
/** A message between the client and a plugin. Give `type` a prefix, such as `kml:add`. */
export interface PluginMessage {
  readonly type: string;
}

/**
 * What a plugin and the main thread say to each other. An interface of your own that has
 * these properties makes both sides typed. All of it is sent to or from a worker, so it can
 * only have what the structured clone algorithm copies: no functions, and no methods of classes.
 *
 * @example
 * ```ts
 * interface KmlContract {
 *   options: { name: string };
 *   messages: { type: "kml:highlight"; id: string };
 *   requests: { "kml:add": { message: { kml: Kml }; answer: { count: number } } };
 *   events: { type: "kml:added"; count: number };
 *   info: { "text/html": string; "application/geo+json": FeatureCollection };
 * }
 * ```
 */
export interface PluginContract {
  /** The options that the plugin is made with. */
  readonly options: unknown;
  /** The messages to the plugin that have no answer. A union, when there are several. */
  readonly messages: PluginMessage;
  /** By `type`, the messages to the plugin that have an answer. */
  readonly requests: object;
  /** The messages from the plugin. A union, when there are several. */
  readonly events: PluginMessage;
  /**
   * By format, what the plugin says is at a pixel. It can be anything, under any name of a format. One that others know, such as `text/html` or
   * `application/geo+json`, lets an application use the layer without knowing the plugin.
   */
  readonly info?: object;
}

/** The contract of a plugin that has none: every message is allowed. */
export interface AnyContract extends PluginContract {
  readonly requests: Readonly<
    Record<string, { readonly message: object; readonly answer: unknown }>
  >;
  readonly info: Readonly<Record<string, unknown>>;
}

/** The `type`s of the requests of a contract. */
export type RequestType<C extends PluginContract> = keyof C["requests"] & string;

/** The message of a request, with its `type`. */
export type RequestMessage<C extends PluginContract, T extends RequestType<C>> = {
  readonly [K in T]: { readonly type: K } & (C["requests"][K] extends { readonly message: infer M }
    ? M
    : unknown);
}[T];

/** The answer to a request. */
export type RequestAnswer<
  C extends PluginContract,
  T extends RequestType<C>,
> = C["requests"][T] extends { readonly answer: infer A } ? A : unknown;

/** The formats in which a plugin says what is at a pixel. */
export type InfoFormat<C extends PluginContract> = C extends { readonly info: infer I }
  ? keyof I & string
  : never;

/** What a plugin gives for a format. */
export type InfoContent<C extends PluginContract, F extends InfoFormat<C>> = C extends {
  readonly info: infer I;
}
  ? I[F & keyof I]
  : never;

/**
 * A box as `[west, south, east, north]`, in the units of the coordinate reference system. It has
 * x first for every one of them, whatever the order of its axes.
 */
export type BoundingBox = readonly [west: number, south: number, east: number, north: number];

/** All values of a dimension from `start` up to and including `end`. */
export interface DimensionInterval {
  readonly start: string | number | Date;
  readonly end: string | number | Date;
}

/** A value of a dimension, such as a time or an elevation. */
export type DimensionValue = string | number | Date | DimensionInterval;

/** One value of a dimension, or several. */
export type DimensionValues = DimensionValue | readonly DimensionValue[];

/** An image to draw, whatever the protocol that asks for it. */
export interface DrawOptions {
  /** The names of the layers to draw, the first at the bottom. */
  readonly layers: readonly string[];
  /**
   * The name of a style for each layer. An empty one is the default style.
   *
   * @defaultValue The default style of each layer.
   */
  readonly styles?: readonly string[];
  /** The coordinate reference system, just as the layers have it: `EPSG:3857`. */
  readonly crs: string;
  /** The box to draw, as `[west, south, east, north]` for every `crs`. */
  readonly bbox: BoundingBox;
  /**
   * The time or times to draw.
   *
   * @defaultValue None: it is up to the plugin.
   */
  readonly time?: DimensionValues;
  /**
   * The elevation or elevations to draw.
   *
   * @defaultValue None: it is up to the plugin.
   */
  readonly elevation?: DimensionValues;
  /**
   * The values of other dimensions, by their name.
   *
   * @defaultValue None: it is up to the plugin.
   */
  readonly dimensions?: Readonly<Record<string, DimensionValues>>;
  /** The width of the image, in pixels of the image. */
  readonly width: number;
  /** The height of the image, in pixels of the image. */
  readonly height: number;
  /**
   * How many pixels of the image there are for one of the page. It does not change the size of
   * the image: plugins draw icons and lines this much larger.
   *
   * @defaultValue `1`
   */
  readonly pixelRatio?: number;
  /**
   * Whether the background is transparent.
   *
   * @defaultValue `true`, unless there is a `bgcolor`.
   */
  readonly transparent?: boolean;
  /**
   * The color of the background, as `#RRGGBB`.
   *
   * @defaultValue White, when `transparent` is `false`.
   */
  readonly bgcolor?: string;
  /**
   * The format of the image, such as `image/png`, to get a `Blob`.
   *
   * @defaultValue None: an `ImageBitmap`, which is faster.
   */
  readonly format?: string;
  /**
   * Whether the image is upside down, as WebGL wants a texture.
   *
   * @defaultValue `false`
   */
  readonly flipY?: boolean;
  /**
   * Whether the image has the texts of its layers, such as names. Without them, an application can
   * place them on its own. What is a part of a symbol always stays, such as the letters in it.
   *
   * @defaultValue `true`
   */
  readonly labels?: boolean;
  /**
   * Whether the image can come from the cache and be kept there, and whether the same request
   * at the same time shares one drawing. Without it, this request always draws its own.
   *
   * @defaultValue `true`, unless the worker has no cache.
   */
  readonly cache?: boolean;
}

/** What to do when a layer fails: reject the request, or go on without the layer and say why. */
export type OnLayerError = "fail" | "draw-rest";

/** What to ask about a pixel of an image. What only matters for drawing it is not used. */
export interface InfoOptions<Format extends string = string> extends DrawOptions {
  /**
   * The layers to ask, which have to be in `layers`. One that cannot be queried is an error.
   *
   * @defaultValue All `layers` that can be queried.
   */
  readonly queryLayers?: readonly string[];
  /** The format of the answers: one that the plugins of the layers have. */
  readonly infoFormat: Format;
  /** The column of the pixel, from 0 at the left. */
  readonly i: number;
  /** The row of the pixel, from 0 at the top. */
  readonly j: number;
  /**
   * How many features each layer should give at most. It is passed on to the plugins, and what
   * they give is not counted.
   *
   * @defaultValue `1`
   */
  readonly featureCount?: number;
}

/** What one layer has at a pixel. */
export interface FeatureInfoAnswer<Content> {
  /** The name of the layer. */
  readonly layer: string;
  /** The format of `content`. */
  readonly infoFormat: string;
  /** What the plugin gives for this format. */
  readonly content: Content;
}

/** A box in one coordinate reference system. */
export interface AreaInCrs {
  /** The coordinate reference system of `bbox`. */
  readonly crs: string;
  /** The area, as `[west, south, east, north]`. */
  readonly bbox: BoundingBox;
}

/** An area of a layer whose images are not right any more. */
export interface OutdatedArea {
  /** The name of the layer. */
  readonly layer: string;
  /** The name of the only style that has changed. Without it, all have. */
  readonly style?: string;
  /** The coordinate reference system of `bbox`. */
  readonly crs?: string;
  /**
   * The area, as `[west, south, east, north]`. Without it, the whole layer. Images in another CRS than
   * `crs` are all outdated.
   */
  readonly bbox?: BoundingBox;
  /**
   * The area in several CRSs, in place of `crs` and `bbox`. Each can be there more than once. Images in
   * a CRS that is not there are all outdated.
   */
  readonly areas?: readonly AreaInCrs[];
}

/** The name of a style, and its title for people. */
export interface MapStyle {
  readonly name: string;
  /** @defaultValue The name. */
  readonly title?: string;
}

/** A layer inside of another one, which also has the CRSs and styles of that one. */
export interface InnerLayer {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /** The coordinate reference systems that it can be drawn in, such as `EPSG:3857`. */
  readonly crs?: readonly string[];
  /** The styles that can be asked for. */
  readonly styles?: readonly MapStyle[];
  /** Where it has something, in degrees of longitude and latitude. */
  readonly bounds?: BoundingBox;
  /** The denominator of the largest scale that it is meant for: `5000` for 1:5000. */
  readonly minScaleDenominator?: number;
  /** The denominator of the smallest scale that it is meant for. */
  readonly maxScaleDenominator?: number;
  /**
   * Whether it can be asked what is at a pixel.
   *
   * @defaultValue That of the layer around it, or `false`.
   */
  readonly queryable?: boolean;
  /** The layers inside of it. It can be drawn itself as well, and each of them on its own. */
  readonly layers?: readonly InnerLayer[];
}

/**
 * What there is to know about a layer, whatever the protocol. What only one of them needs is
 * said when the layer is added to it.
 */
export interface MapLayer extends InnerLayer {
  readonly crs: readonly string[];
}
