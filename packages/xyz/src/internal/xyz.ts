import type { Protocol } from "@map-worker/core/protocol";
import { type TileGrid, webMercatorQuad } from "@wmts-ts/grid";

import { XyzClient } from "./client.js";
import type { XyzServerOptions } from "./server-options.js";

/** The options of {@link xyz}. */
export interface XyzOptions {
  /**
   * The grid that the tiles are of. For several grids, add the protocol once for each: they share
   * the plugins and the cache.
   *
   * @defaultValue `webMercatorQuad` of `@wmts-ts/grid`, as nearly all maps on the web have it.
   */
  readonly grid?: TileGrid;
  /**
   * How long a tile can take, in milliseconds.
   *
   * @defaultValue None: there is no limit.
   */
  readonly timeoutMs?: number;
  /**
   * Whether to draw the tiles around those that are asked for into the cache, while there is
   * nothing else to do. They are there at once when the map is moved. It takes processor time and
   * battery for tiles that may never be seen.
   *
   * @defaultValue `false`
   */
  readonly drawAhead?: boolean;
  /**
   * The URL of `@map-worker/xyz/server`, for a setup in which that file is not found by itself.
   *
   * @defaultValue The file beside this one.
   */
  readonly url?: string | URL;
}

/**
 * XYZ tiles, for `addProtocol` of a `MapWorker`.
 *
 * @param options - The grid of the tiles, and how long they can take.
 * @returns The protocol. Its client is an {@link XyzClient}.
 *
 * @example
 * ```ts
 * const client = await worker.addProtocol(xyz());
 * const polar = await worker.addProtocol(xyz({ grid: nasaArctic }));
 * ```
 */
export function xyz({
  grid = webMercatorQuad,
  timeoutMs,
  drawAhead = false,
  url,
}: XyzOptions = {}): Protocol<XyzClient> {
  const options: XyzServerOptions = { grid: grid.id, crs: grid.crs };
  return {
    // Bundlers look for just this form, so keep it as it is.
    url: url ?? new URL("../server.js", import.meta.url),
    options,
    connect: (link) => new XyzClient(link, grid, timeoutMs, drawAhead),
  };
}
