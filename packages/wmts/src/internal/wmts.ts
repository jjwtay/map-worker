import type { Protocol } from "@map-worker/core/protocol";

import { WmtsClient } from "./client.js";

/** The options of {@link wmts}. */
export interface WmtsOptions {
  /**
   * The title of the service in the capabilities.
   *
   * @defaultValue `"WMTS in a web worker"`
   */
  readonly title?: string;
  /**
   * How long a request such as `getTile` can take, in milliseconds.
   *
   * @defaultValue None: there is no limit.
   */
  readonly timeoutMs?: number;
  /**
   * The URL of `@map-worker/wmts/server`, for a setup in which that file is not found by itself.
   *
   * @defaultValue The file beside this one.
   */
  readonly url?: string | URL;
}

/**
 * WMTS, for `addProtocol` of a `MapWorker`.
 *
 * @param options - The title of the service, and how long its requests can take.
 * @returns The protocol. Its client is a {@link WmtsClient}.
 *
 * @example
 * ```ts
 * const client = await worker.addProtocol(wmts({ title: "Districts" }));
 * await client.addLayers(districts, { grids: [webMercatorQuad, nasaArctic] });
 * ```
 */
export function wmts({
  title = "WMTS in a web worker",
  timeoutMs,
  url,
}: WmtsOptions = {}): Protocol<WmtsClient> {
  return {
    // Bundlers look for just this form, so keep it as it is.
    url: url ?? new URL("../server.js", import.meta.url),
    connect: (link) => new WmtsClient(link, title, timeoutMs),
  };
}
