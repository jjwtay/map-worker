import type { Protocol } from "@map-worker/core/protocol";

import { WfsClient } from "./client.js";
import { checkWhole } from "./feature-request.js";

/** The options of {@link wfs}. */
export interface WfsOptions {
  /**
   * How many features `getFeature` gives when no `count` is asked for.
   *
   * @defaultValue `1000`, or `maxCount` when that is less.
   */
  readonly defaultCount?: number;
  /**
   * How many features `getFeature` gives at most. Copying many to the page blocks it.
   *
   * @defaultValue `10000`
   */
  readonly maxCount?: number;
  /**
   * How long a request can take, in milliseconds.
   *
   * @defaultValue None: there is no limit.
   */
  readonly timeoutMs?: number;
  /**
   * The URL of `@map-worker/wfs/server`, for a setup in which that file is not found by itself.
   *
   * @defaultValue The file beside this one.
   */
  readonly url?: string | URL;
}

/**
 * WFS, for `addProtocol` of a `MapWorker`: the features of the layers, and not images of them.
 *
 * @param options - How many features there can be in a page, and how long they can take.
 * @returns The protocol. Its client is a {@link WfsClient}.
 * @throws RangeError when `defaultCount` or `maxCount` is not a whole number from 1.
 *
 * @example
 * ```ts
 * const client = await worker.addProtocol(wfs());
 * await client.addLayers(parcels);
 * ```
 */
export function wfs({
  maxCount = 10_000,
  defaultCount = Math.min(1000, maxCount),
  timeoutMs,
  url,
}: WfsOptions = {}): Protocol<WfsClient> {
  checkWhole("maxCount", maxCount, 1);
  checkWhole("defaultCount", defaultCount, 1);
  return {
    // Bundlers look for just this form, so keep it as it is.
    url: url ?? new URL("../server.js", import.meta.url),
    connect: (link) => new WfsClient(link, { defaultCount, maxCount }, timeoutMs),
  };
}
