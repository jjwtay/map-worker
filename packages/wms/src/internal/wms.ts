import type { OnLayerError, Protocol } from "@map-worker/core/protocol";

import { WmsClient } from "./client.js";
import type { WmsServerOptions } from "./messages.js";

/** The options of {@link wms}. */
export interface WmsOptions {
  /**
   * The title of the service in the capabilities.
   *
   * @defaultValue `"WMS in a web worker"`
   */
  readonly title?: string;
  /**
   * What a request does when a layer fails or takes too long: `"fail"` rejects the request, and
   * `"draw-rest"` goes on without the layer, and says why.
   *
   * @defaultValue `"fail"`
   */
  readonly onLayerError?: OnLayerError;
  /**
   * How long a request such as `getMap` can take, in milliseconds. With
   * `onLayerError: "draw-rest"`, the image of the layers that are done can come later, when a
   * plugin keeps the worker busy.
   *
   * @defaultValue None: there is no limit.
   */
  readonly timeoutMs?: number;
  /**
   * The URL of `@map-worker/wms/server`, for a setup in which that file is not found by itself.
   *
   * @defaultValue The file beside this one.
   */
  readonly url?: string | URL;
}

/**
 * WMS, for `addProtocol` of a `MapWorker`.
 *
 * @param options - The title of the service, and defaults for its requests.
 * @returns The protocol. Its client is a {@link WmsClient}.
 *
 * @example
 * ```ts
 * const client = await worker.addProtocol(wms({ title: "Districts" }));
 * ```
 */
export function wms(options: WmsOptions = {}): Protocol<WmsClient> {
  const { title = "WMS in a web worker", onLayerError, timeoutMs, url } = options;
  const serverOptions: WmsServerOptions = { title };
  return {
    // Bundlers look for just this form, so keep it as it is.
    url: url ?? new URL("../server.js", import.meta.url),
    options: serverOptions,
    connect: (link) => new WmsClient(link, { onLayerError, timeoutMs }),
  };
}
