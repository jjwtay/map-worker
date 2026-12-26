import type { Protocol } from "@map-worker/core/protocol";

import type { ViewCamera } from "../types.js";
import { ViewClient } from "./client.js";

/** The options of {@link view}. */
export interface ViewOptions {
  /**
   * How long an image can take, in milliseconds.
   *
   * @defaultValue None: there is no limit.
   */
  readonly timeoutMs?: number;
  /**
   * The URL of `@map-worker/view/server`, for a setup in which that file is not found by itself.
   *
   * @defaultValue The file beside this one.
   */
  readonly url?: string | URL;
}

/**
 * Images of a whole 3D view, for `addProtocol` of a `MapWorker`. Use one worker for each globe:
 * a plugin only knows the last camera that it was sent.
 *
 * @param options - How long the images can take.
 * @returns The protocol. Its client is a {@link ViewClient}.
 *
 * @example
 * ```ts
 * const client = await worker.addProtocol(view<GlobeCamera>());
 * await client.addLayers(storms);
 * const image = await client.getView({ layers: ["storms"], camera });
 * ```
 */
export function view<Camera extends ViewCamera = ViewCamera>({
  timeoutMs,
  url,
}: ViewOptions = {}): Protocol<ViewClient<Camera>> {
  return {
    // Bundlers look for just this form, so keep it as it is.
    url: url ?? new URL("../server.js", import.meta.url),
    connect: (link) => new ViewClient<Camera>(link, timeoutMs),
  };
}
