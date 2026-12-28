import {
  type AnyContract,
  errorFromData,
  type FeatureInfoAnswer,
  type InfoContent,
  type InfoFormat,
  type OutdatedArea,
  type PluginContract,
  type PluginHandle,
  type ProtocolLink,
  type RequestLimits,
} from "@map-worker/core/protocol";
import { webMercatorQuad } from "@wmts-ts/grid";
import type { Capabilities } from "@wmts-ts/wmts100";

import type {
  AddLayersOptions,
  GetCapabilitiesOptions,
  GetFeatureInfoOptions,
  GetTileOptions,
} from "../types.js";
import { capabilitiesOf } from "./capabilities.js";
import { Grids } from "./grids.js";
import type {
  LayerDetails,
  Offered,
  PixelAnswer,
  Refused,
  TileAnswer,
  WmtsEvent,
  WmtsRequest,
} from "./messages.js";
import { infoJob, tileRequest, tilesToDrawAhead } from "./tile-request.js";

/** The layers of a plugin that were added to WMTS. */
export interface WmtsLayers<C extends PluginContract = AnyContract> {
  /**
   * Asks the layers of this plugin what is at a pixel of a tile, with the types of its contract.
   * The `layers` can be those of the whole tile that is shown: those of other plugins are left out.
   */
  readonly getFeatureInfo: <F extends InfoFormat<C>>(
    options: GetFeatureInfoOptions<F>,
  ) => Promise<readonly FeatureInfoAnswer<InfoContent<C, F>>[]>;
  /** Takes the layers out of WMTS. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}

/** The events of a {@link WmtsClient}. */
export interface WmtsEvents {
  /** The layers or their grids have changed: `getCapabilities` gives something new. */
  readonly capabilities: { readonly updateSequence: string };
  /** Images of this area of a layer in WMTS are not right any more: ask for the tiles again. */
  readonly outdated: OutdatedArea;
}

/** The answer, unless the server has refused. */
function accepted<Answer extends object>(answer: Answer | Refused): Answer {
  if ("refused" in answer) {
    throw errorFromData(answer.refused);
  }
  return answer;
}

/** The client of WMTS in a worker: `addProtocol(wmts())` gives one. */
export class WmtsClient {
  readonly #link: ProtocolLink;
  readonly #title: string;
  readonly #timeoutMs: number | undefined;
  readonly #drawAhead: boolean;
  readonly #grids = new Grids();
  /** How to listen to each event. */
  readonly #listen: {
    readonly [K in keyof WmtsEvents]: (listener: (event: WmtsEvents[K]) => void) => () => void;
  };

  constructor(
    link: ProtocolLink,
    title: string,
    timeoutMs: number | undefined,
    drawAhead: boolean,
  ) {
    this.#link = link;
    this.#title = title;
    this.#timeoutMs = timeoutMs;
    this.#drawAhead = drawAhead;
    const onMessage = (listener: (event: WmtsEvent) => void) =>
      // The server only sends these.
      link.on("message", (event) => listener(event as WmtsEvent));
    onMessage(({ plugins }) => this.#grids.keep(plugins));
    this.#listen = {
      outdated: (listener) => link.on("outdated", listener),
      capabilities: (listener) => onMessage(({ updateSequence }) => listener({ updateSequence })),
    };
  }

  /**
   * Adds the layers of a plugin, also those that it gets later. For a plugin whose layers are
   * there already, this only changes the options.
   *
   * @param plugin - What `addPlugin` of the same worker gave.
   * @param options - The grids that they are in, and what the capabilities say about them besides.
   * @returns What to ask only these layers with, and to take them out again.
   * @throws RangeError when there are no `grids`, or two with the same `id` that are not the same.
   * @throws {@link MapWorkerError} when none of the layers has the CRS of a grid, or the plugin
   * was removed.
   */
  async addLayers<C extends PluginContract>(
    plugin: PluginHandle<C>,
    { grids = [webMercatorQuad], capabilities = {} }: AddLayersOptions = {},
  ): Promise<WmtsLayers<C>> {
    this.#grids.check(plugin, grids);
    const details: LayerDetails = { grids, capabilities };
    const added = await this.#link.addLayers(plugin, details);
    this.#grids.set(plugin, added.plugin, grids);
    return {
      getFeatureInfo: async <F extends InfoFormat<C>>(info: GetFeatureInfoOptions<F>) =>
        // The plugin promises this type with its contract. It cannot be checked here.
        (await this.#featureInfo(info, added.plugin)) as readonly FeatureInfoAnswer<
          InfoContent<C, F>
        >[],
      remove: added.remove,
    };
  }

  /**
   * Draws a tile, or takes it from the cache.
   *
   * @param options - Which tile. With a `format`, the image is a `Blob`.
   * @returns The image. Close an `ImageBitmap` when it is not needed any more.
   * @throws RangeError when there is no such grid or tile, or another option cannot be right.
   * @throws {@link MapWorkerError} when the layer is not in the grid, or the worker cannot draw it.
   */
  async getTile(options: GetTileOptions & { readonly format: string }): Promise<Blob>;
  async getTile(options: GetTileOptions & { readonly format?: never }): Promise<ImageBitmap>;
  async getTile(options: GetTileOptions): Promise<ImageBitmap | Blob>;
  async getTile(options: GetTileOptions): Promise<ImageBitmap | Blob> {
    const grid = this.#grids.find(options.grid);
    const map = tileRequest(grid, options);
    const around = this.#drawAhead ? tilesToDrawAhead(grid, options) : undefined;
    const answer = await this.#ask(
      { type: "getTile", grid: grid.id, map, ...(around !== undefined && { around }) },
      options,
    );
    // The server always answers this request so.
    return accepted(answer as TileAnswer).image;
  }

  /**
   * Asks what is at a pixel of a tile, whatever plugins its layers are of. What that is depends on
   * the plugin, so it is `unknown` here. For the layers of one plugin, use `getFeatureInfo` of what
   * {@link WmtsClient.addLayers} gives, which has its types.
   *
   * @param options - The options of the tile that is shown, with the pixel and a format.
   * @returns What each layer has there, the topmost first, without those that have nothing.
   * @throws RangeError when an option cannot be right, such as a tile that the grid does not have.
   * @throws {@link MapWorkerError} when a layer cannot be queried, or cannot answer.
   */
  async getFeatureInfo(
    options: GetFeatureInfoOptions,
  ): Promise<readonly FeatureInfoAnswer<unknown>[]> {
    return this.#featureInfo(options);
  }

  /**
   * The capabilities, with the layers that there are now. A layer that is in none of its grids is
   * left out, and so are URLs, since there are none.
   *
   * @param options - For a coordinate reference system that is not of EPSG.
   * @throws UnknownCrsError of `@wmts-ts/parser` for such a system without the option.
   */
  async getCapabilities(options: GetCapabilitiesOptions = {}): Promise<Capabilities> {
    // The server always answers this request so.
    const offered = (await this.#ask({ type: "getOffered" })) as Offered;
    return capabilitiesOf(this.#title, offered, options);
  }

  /**
   * Listens to WMTS.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof WmtsEvents>(type: K, listener: (event: WmtsEvents[K]) => void): () => void {
    return this.#listen[type](listener);
  }

  async #featureInfo(
    options: GetFeatureInfoOptions,
    plugin?: number,
  ): Promise<readonly FeatureInfoAnswer<unknown>[]> {
    const grid = this.#grids.find(options.grid);
    const job = { ...infoJob(grid, options), plugin };
    const answer = await this.#ask({ type: "getFeatureInfo", grid: grid.id, job }, options);
    // The server always answers this request so.
    return accepted(answer as PixelAnswer).answers;
  }

  async #ask(
    request: WmtsRequest,
    { signal, timeoutMs = this.#timeoutMs }: Pick<RequestLimits, "signal" | "timeoutMs"> = {},
  ): Promise<unknown> {
    return this.#link.request(request, { signal, timeoutMs });
  }
}
