/** The types that a layer plugin is made of. */
import type { FeatureSource } from "./feature-types.js";
import type { PlacedLabel } from "./label-types.js";
import type {
  AnyContract,
  DrawOptions,
  InfoContent,
  InfoFormat,
  MapLayer,
  OutdatedArea,
  PluginContract,
  PluginMessage,
  RequestAnswer,
  RequestMessage,
  RequestType,
} from "./types.js";

/** What a plugin has to draw: one layer of a map. */
export interface RenderRequest extends Pick<
  DrawOptions,
  "crs" | "bbox" | "width" | "height" | "time" | "elevation" | "dimensions"
> {
  /** The name of the layer. */
  readonly layer: string;
  /** The name of the style. Without it, the default style. */
  readonly style?: string;
  /** How much larger than usual to draw icons and lines. */
  readonly pixelRatio: number;
  /**
   * Whether it is drawn ahead, so that nobody waits for it yet. What it needs can be loaded after
   * what other images need. Somebody can still ask for the image while it is being drawn.
   */
  readonly isAhead?: boolean;
  /**
   * Is `false` when the image has to be without texts: those that `labels` of the plugin gives.
   * Without it, they are drawn.
   */
  readonly labels?: boolean;
}

/** What a plugin is asked about a pixel of a map: one layer of it. */
export interface InfoRequest<Format extends string = string> extends Omit<
  RenderRequest,
  "isAhead" | "labels"
> {
  /** The format to answer in: one of the `infoFormats` of the plugin. */
  readonly infoFormat: Format;
  /** The column of the pixel, from 0 at the left. */
  readonly i: number;
  /** The row of the pixel, from 0 at the top. */
  readonly j: number;
  /** How many features to give at most. */
  readonly featureCount: number;
}

/** What a plugin is asked for the texts of a map with: one layer of it. */
export type LabelRequest = Omit<RenderRequest, "isAhead" | "labels">;

/** What a plugin draws on. */
export type PluginImage = ImageBitmap | OffscreenCanvas;

/** What a plugin is asked for the legend of a layer with. */
export interface LegendRequest {
  /** The name of the layer. */
  readonly layer: string;
  /** The name of the style. Without it, the default style. */
  readonly style?: string;
  /**
   * The denominator of the scale of the map, such as 25,000 for 1:25,000. What is not drawn at it is
   * left out. Without it, the legend has what is drawn at any scale.
   */
  readonly scaleDenominator?: number;
  /** The width of the image of an entry in pixels. An entry can have another one. */
  readonly width: number;
  /** The height of the image of an entry in pixels. An entry can have another one. */
  readonly height: number;
  /** How much larger than usual to draw icons and lines. */
  readonly pixelRatio: number;
}

/** One symbol of a legend, and what it means. */
export interface LegendEntry {
  /** What it means, for people. Without it, the symbol has no text. */
  readonly title?: string;
  /** The symbol. It stays yours: it is only copied. */
  readonly image: PluginImage;
}

/** What a plugin can do with the server that it runs in. */
export interface PluginHost<C extends PluginContract = AnyContract> {
  /**
   * Says that images of a layer are not right any more. For something that has moved, do so for
   * the area where it was and the one where it is, with room for its icon.
   */
  readonly invalidate: (area: OutdatedArea) => void;
  /**
   * Says that `layers` gives something else than before. When that cannot be used, such as a
   * name that is taken, this throws a {@link MapWorkerError} and the layers stay as they were.
   */
  readonly layersChanged: () => void;
  /** Sends a message to all that listen on the main thread. */
  readonly send: (message: C["events"]) => void;
}

/**
 * The half of a plugin that runs in the worker. The default export of its module is a class that
 * implements this, whose constructor takes a {@link PluginHost} and the options of the contract.
 * It can also be a {@link PluginFactory}.
 *
 * @example
 * ```ts
 * export default class KmlPlugin implements LayerPlugin<KmlContract> {
 *   readonly #name: string;
 *
 *   constructor(host: PluginHost<KmlContract>, options: KmlContract["options"]) {
 *     this.#name = options.name;
 *   }
 *
 *   layers(): readonly MapLayer[] {
 *     return [{ name: this.#name, title: "KML", crs: ["EPSG:3857"] }];
 *   }
 *
 *   render({ width, height }: RenderRequest): PluginImage {
 *     return new OffscreenCanvas(width, height);
 *   }
 * }
 * ```
 */
export interface LayerPlugin<C extends PluginContract = AnyContract> {
  /**
   * What takes time before there are layers, such as loading data, since a constructor cannot
   * wait. The layers are read once it is done. When it fails, the plugin is not added.
   */
  readonly init?: () => void | Promise<void>;
  /**
   * The layers. Each needs a CRS, its own or one of a layer that it is in, and can be drawn in no
   * others. Which protocols have them is up to the application.
   */
  readonly layers: () => readonly MapLayer[];
  /**
   * Draws a layer, on an image of just the `width` and `height` of the request. The image stays
   * yours: it is only copied, so you can keep it to give it again. Consider what is just outside
   * of the box as well, whose icon or outline can reach into it.
   *
   * `signal` is aborted when nobody waits for the image any more. That is only noticed between
   * chunks of work: see {@link yieldToMessages}.
   */
  readonly render: (
    request: RenderRequest,
    signal: AbortSignal,
  ) => PluginImage | Promise<PluginImage>;
  /** The formats in which `featureInfo` answers. */
  readonly infoFormats?: readonly InfoFormat<C>[];
  /**
   * Says what is at a pixel, for a layer that is `queryable`. It is up to you what that is, how
   * near to the pixel it has to be, and that it fits the format. Give `undefined` when there is
   * nothing. An icon can reach into the box from just outside of it, as for `render`.
   *
   * `signal` is aborted when nobody waits for the answer any more.
   */
  readonly featureInfo?: (
    request: InfoRequest<InfoFormat<C>>,
    signal: AbortSignal,
  ) =>
    | InfoContent<C, InfoFormat<C>>
    | undefined
    | Promise<InfoContent<C, InfoFormat<C>> | undefined>;
  /**
   * Says what the symbols of a layer mean, in the order in which they are shown. A legend that is
   * one image already can be the only entry, without a title. Give none for a layer without one.
   *
   * `signal` is aborted when nobody waits for the answer any more.
   */
  readonly legend?: (
    request: LegendRequest,
    signal: AbortSignal,
  ) => readonly LegendEntry[] | Promise<readonly LegendEntry[]>;
  /**
   * Gives the texts that an image of this map has, as data, for an application that places them on
   * its own. That are those that `render` leaves out when `labels` of its request is `false`, and
   * also those that had no room in the image. Without this method, the plugin has no texts.
   *
   * `signal` is aborted when nobody waits for the answer any more.
   */
  readonly labels?: (
    request: LabelRequest,
    signal: AbortSignal,
  ) => readonly PlacedLabel[] | Promise<readonly PlacedLabel[]>;
  /** The features of its layers, for protocols that ask for them and not for images. */
  readonly features?: FeatureSource;
  /**
   * Gets each message that is sent to all plugins or to this one, so look at its `type` first.
   * All plugins get the same object: do not change it.
   */
  readonly onMessage?: (message: PluginMessage) => void | Promise<void>;
  /** Answers a request to this plugin. */
  readonly onRequest?: (
    message: RequestMessage<C, RequestType<C>>,
  ) => RequestAnswer<C, RequestType<C>> | Promise<RequestAnswer<C, RequestType<C>>>;
  /** Is called when the plugin is removed. */
  readonly dispose?: () => void;
}

/**
 * Makes an instance of a plugin, for those who prefer a closure to a class. It can be the default
 * export of the module of a plugin. It can be async, so it does not need `init`.
 */
export type PluginFactory<C extends PluginContract = AnyContract> = (
  host: PluginHost<C>,
  options: C["options"],
) => LayerPlugin<C> | Promise<LayerPlugin<C>>;
