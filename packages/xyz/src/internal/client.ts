import type {
  DrawAnswer,
  OutdatedArea,
  PluginContract,
  PluginHandle,
  ProtocolLink,
} from "@map-worker/core/protocol";
import type { TileGrid } from "@wmts-ts/grid";

import type { GetTileOptions, XyzLayers } from "../types.js";
import type { TileRequest } from "./messages.js";
import { tileRequest, tilesToDrawAhead } from "./tile-request.js";

/** The events of an {@link XyzClient}. */
export interface XyzEvents {
  /** Images of this area of a layer in XYZ are not right any more: ask for the tiles again. */
  readonly outdated: OutdatedArea;
}

/** The client of XYZ tiles in a worker: `addProtocol(xyz())` gives one. */
export class XyzClient {
  readonly #link: ProtocolLink;
  readonly #grid: TileGrid;
  readonly #timeoutMs: number | undefined;
  readonly #drawAhead: boolean;

  constructor(
    link: ProtocolLink,
    grid: TileGrid,
    timeoutMs: number | undefined,
    drawAhead: boolean,
  ) {
    this.#link = link;
    this.#grid = grid;
    this.#timeoutMs = timeoutMs;
    this.#drawAhead = drawAhead;
  }

  /**
   * Adds the layers of a plugin, also those that it gets later.
   *
   * @param plugin - What `addPlugin` of the same worker gave.
   * @returns What to take them out again with.
   * @throws {@link MapWorkerError} when none of the layers has the CRS of the grid, or the plugin
   * was removed.
   */
  async addLayers<C extends PluginContract>(plugin: PluginHandle<C>): Promise<XyzLayers> {
    const { remove } = await this.#link.addLayers(plugin);
    return { remove };
  }

  /**
   * Draws a tile, or takes it from the cache.
   *
   * @param options - Which tile. With a `format`, the image is a `Blob`.
   * @returns The image. Close an `ImageBitmap` when it is not needed any more.
   * @throws RangeError when the grid has no such tile, or another option cannot be right.
   * @throws {@link MapWorkerError} when the worker cannot draw it.
   */
  async getTile(options: GetTileOptions & { readonly format: string }): Promise<Blob>;
  async getTile(options: GetTileOptions & { readonly format?: never }): Promise<ImageBitmap>;
  async getTile(options: GetTileOptions): Promise<ImageBitmap | Blob>;
  async getTile(options: GetTileOptions): Promise<ImageBitmap | Blob> {
    const { signal, timeoutMs = this.#timeoutMs } = options;
    const request: TileRequest = {
      map: tileRequest(this.#grid, options),
      ...(this.#drawAhead && { around: tilesToDrawAhead(this.#grid, options) }),
    };
    const answer = await this.#link.request(request, { signal, timeoutMs });
    // The server always answers with an image.
    return (answer as DrawAnswer).image;
  }

  /**
   * Listens to XYZ.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof XyzEvents>(type: K, listener: (event: XyzEvents[K]) => void): () => void {
    return this.#link.on(type, listener);
  }
}
