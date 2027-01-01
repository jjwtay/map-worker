import {
  type AnyContract,
  type DrawAnswer,
  errorFromData,
  type InfoAnswer,
  type InfoContent,
  type InfoFormat,
  type LabelAnswer,
  MapWorkerError,
  type OutdatedArea,
  type PluginContract,
  type PluginHandle,
  type ProtocolLink,
  type RequestLimits,
} from "@map-worker/core/protocol";
import type { WMSCapabilities } from "@wms-ts/wms130";

import type {
  AddLayersOptions,
  FeatureInfoResult,
  GetFeatureInfoOptions,
  GetLegendGraphicOptions,
  GetMapOptions,
  LabelsResult,
  LegendEntries,
  LegendImage,
  MapResult,
} from "../types.js";
import { legendRequest } from "./legend-request.js";
import { infoJob, mapRequest } from "./map-request.js";
import type { LegendSheetAnswer, WmsEvent, WmsRequest } from "./messages.js";

/** The layers of a plugin that were added to WMS. */
export interface WmsLayers<C extends PluginContract = AnyContract> {
  /**
   * Asks the layers of this plugin what is at a pixel, with the types of its contract. The
   * `layers` can be those of the whole map that is shown: those of other plugins are left out.
   */
  readonly getFeatureInfo: <F extends InfoFormat<C>>(
    options: GetFeatureInfoOptions<F>,
  ) => Promise<FeatureInfoResult<InfoContent<C, F>>>;
  /** Takes the layers out of WMS. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}

/** The events of a {@link WmsClient}. */
export interface WmsEvents {
  /** The layers or their styles have changed: `getCapabilities` gives something new. */
  readonly capabilities: { readonly updateSequence: string };
  /** Images of this area of a layer in WMS are not right any more: ask for them again. */
  readonly outdated: OutdatedArea;
}

/** The client of WMS in a worker: `addProtocol(wms())` gives one. */
export class WmsClient {
  readonly #link: ProtocolLink;
  readonly #defaults: Omit<RequestLimits, "signal">;
  /** How to listen to each event. */
  readonly #listen: {
    readonly [K in keyof WmsEvents]: (listener: (event: WmsEvents[K]) => void) => () => void;
  };

  constructor(link: ProtocolLink, defaults: Omit<RequestLimits, "signal">) {
    this.#link = link;
    this.#defaults = defaults;
    this.#listen = {
      outdated: (listener) => link.on("outdated", listener),
      // The server only sends these.
      capabilities: (listener) => link.on("message", (event) => listener(event as WmsEvent)),
    };
  }

  /**
   * Adds the layers of a plugin, also those that it gets later. For a plugin whose layers are
   * there already, this only changes the options.
   *
   * @param plugin - What `addPlugin` of the same worker gave.
   * @param options - What the capabilities say about them besides.
   * @returns What to ask only these layers with, and to take them out again.
   * @throws {@link MapWorkerError} when the plugin was removed.
   */
  async addLayers<C extends PluginContract>(
    plugin: PluginHandle<C>,
    options: AddLayersOptions = {},
  ): Promise<WmsLayers<C>> {
    const added = await this.#link.addLayers(plugin, options);
    return {
      getFeatureInfo: async <F extends InfoFormat<C>>(info: GetFeatureInfoOptions<F>) =>
        // The plugin promises this type with its contract. It cannot be checked here.
        (await this.#featureInfo(info, added.plugin)) as FeatureInfoResult<InfoContent<C, F>>,
      remove: added.remove,
    };
  }

  /** The capabilities, with the layers that there are now. */
  async getCapabilities(): Promise<WMSCapabilities> {
    // The server always answers this request with capabilities.
    return (await this.#ask({ type: "getCapabilities" })) as WMSCapabilities;
  }

  /**
   * Draws a map.
   *
   * @param options - What to draw. With a `format`, the image is a `Blob`.
   * @returns The image, and with `onLayerError: "draw-rest"` the layers that are missing in it.
   * @throws RangeError when an option cannot be right, such as a `width` of 0.
   * @throws {@link MapWorkerError} when the worker cannot draw it.
   */
  async getMap(options: GetMapOptions & { readonly format: string }): Promise<MapResult<Blob>>;
  async getMap(options: GetMapOptions & { readonly format?: never }): Promise<MapResult>;
  async getMap(options: GetMapOptions): Promise<MapResult<ImageBitmap | Blob>>;
  async getMap(options: GetMapOptions): Promise<MapResult<ImageBitmap | Blob>> {
    const answer = await this.#ask(
      { type: "getMap", map: mapRequest(options) },
      this.#limits(options),
    );
    // The server always answers this request with a map.
    const { image, failed } = answer as DrawAnswer;
    return { image, failed: failed.map(errorFromData) };
  }

  /**
   * Gives the texts of a map, such as names, with their fonts, sizes, and places in degrees. With
   * them and an image with `labels: false`, an application can place the texts on its own.
   *
   * @param options - The options of the map that is shown. What only matters for the image, such as
   * `format` and `labels`, can stay in them, and is not used.
   * @returns The texts, also those that have no room in the image. A layer without texts has none.
   * With `onLayerError: "draw-rest"` also the layers that could not give theirs.
   * @throws RangeError when an option cannot be right, such as a `width` of 0.
   * @throws {@link MapWorkerError} when a layer cannot give its texts.
   *
   * @example
   * ```ts
   * const view = { layers: ["sigmets"], crs, bbox, width, height };
   * const { image } = await client.getMap({ ...view, labels: false });
   * const { labels } = await client.getLabels(view);
   * ```
   */
  async getLabels(options: GetMapOptions): Promise<LabelsResult> {
    const answer = await this.#ask(
      { type: "getLabels", map: mapRequest(options) },
      this.#limits(options),
    );
    // The server always answers this request with texts.
    const { labels, failed } = answer as LabelAnswer;
    return { labels, failed: failed.map(errorFromData) };
  }

  /**
   * Asks what is at a pixel of a map, whatever plugins its layers are of. WMS leaves it open what
   * that is, so it is `unknown` here. For the layers of one plugin, use `getFeatureInfo` of what
   * {@link WmsClient.addLayers} gives, which has its types.
   *
   * @param options - The options of the map that is shown, with the pixel and a format.
   * @returns What each layer has there, the topmost first, without those that have nothing.
   * With `onLayerError: "draw-rest"` also the layers that could not answer.
   * @throws RangeError when an option cannot be right, such as a `featureCount` of 0.
   * @throws {@link MapWorkerError} when a layer cannot be queried, or cannot answer.
   */
  async getFeatureInfo(options: GetFeatureInfoOptions): Promise<FeatureInfoResult<unknown>> {
    return this.#featureInfo(options);
  }

  /**
   * Says what the symbols of a layer mean.
   *
   * @param options - The layer. With the `output` `"entries"`, the answer is a list of symbols and
   * titles, and otherwise one image. With a `format`, that is a `Blob`.
   * @returns The image, or the entries, of which a layer without a legend has none.
   * @throws RangeError when an option cannot be right, such as a `width` of 0.
   * @throws {@link MapWorkerError} when the plugin fails, or with the code `OperationNotSupported`
   * when there is no legend to make an image of.
   */
  async getLegendGraphic(
    options: GetLegendGraphicOptions & { readonly output: "entries" },
  ): Promise<LegendEntries>;
  async getLegendGraphic(
    options: GetLegendGraphicOptions & { readonly output?: "image"; readonly format: string },
  ): Promise<LegendImage<Blob>>;
  async getLegendGraphic(
    options: GetLegendGraphicOptions & { readonly output?: "image"; readonly format?: never },
  ): Promise<LegendImage>;
  async getLegendGraphic(
    options: GetLegendGraphicOptions,
  ): Promise<LegendEntries | LegendImage<ImageBitmap | Blob>>;
  async getLegendGraphic(
    options: GetLegendGraphicOptions,
  ): Promise<LegendEntries | LegendImage<ImageBitmap | Blob>> {
    const { layer, format, output, scale } = options;
    const answer = await this.#ask(legendRequest(options), this.#limits(options));
    // The server always answers this request with one of the two.
    if (output === "entries") {
      return answer as LegendEntries;
    }
    const { image } = answer as LegendSheetAnswer;
    if (image === undefined) {
      const where = scale === undefined ? "" : ` at the scale 1:${scale}`;
      const message = `The layer "${layer}" has no legend${where}`;
      throw new MapWorkerError("OperationNotSupported", message, layer);
    }
    // A browser gives a PNG for a format that it does not have.
    if (image instanceof Blob && image.type !== format) {
      throw new MapWorkerError("InvalidFormat", `The browser cannot write "${format}"`);
    }
    return { image };
  }

  /**
   * Listens to WMS.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof WmsEvents>(type: K, listener: (event: WmsEvents[K]) => void): () => void {
    return this.#listen[type](listener);
  }

  async #featureInfo(
    options: GetFeatureInfoOptions,
    plugin?: number,
  ): Promise<FeatureInfoResult<unknown>> {
    const answer = await this.#ask(
      { type: "getFeatureInfo", job: { ...infoJob(options), plugin } },
      this.#limits(options),
    );
    // The server always answers this request so.
    const { answers, failed } = answer as InfoAnswer;
    return { answers, failed: failed.map(errorFromData) };
  }

  async #ask(request: WmsRequest, limits?: RequestLimits): Promise<unknown> {
    return this.#link.request(request, limits);
  }

  #limits({
    signal,
    timeoutMs = this.#defaults.timeoutMs,
  }: Pick<GetMapOptions, "signal" | "timeoutMs">): RequestLimits {
    return { signal, timeoutMs, onLayerError: this.#defaults.onLayerError };
  }
}
