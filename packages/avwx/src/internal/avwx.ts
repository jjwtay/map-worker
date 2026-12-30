import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { AvwxContract, AvwxLayer, AvwxProduct } from "../types.js";

/** The options of {@link avwx}. */
export interface AvwxOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/avwx/plugin`. */
  readonly url: string | URL;
  /** The layers: products, or objects for those that need another name. */
  readonly layers: readonly (AvwxProduct | AvwxLayer)[];
  /**
   * The address of a proxy, since the Aviation Weather Center does not allow requests of a page
   * (CORS): a complete one, or one that begins with `/`. It has `{url}` where the link goes, such as
   * `https://example.com/proxy?url={url}`. The website of the page itself is loaded without it.
   *
   * @defaultValue None.
   */
  readonly proxy?: string;
  /**
   * The URL of a module of yours whose default export is a `Fetcher`, in place of `proxy`. The
   * worker imports it, so it has to be a file of its own. It can be relative to the page.
   * It gets every link, also those of the website of the page, but for `data:` and `blob:`.
   *
   * @defaultValue None.
   */
  readonly fetcher?: string | URL;
  /**
   * The URL of a module of yours whose default export is of the type `Projections`, to draw in other
   * coordinate systems than web mercator and degrees. Its export `crs` lists them, such as
   * `["EPSG:5041"]`. The worker imports it, so it has to be a file of its own. Here, it can be
   * relative to the page.
   *
   * @defaultValue None.
   */
  readonly projections?: string | URL;
  /**
   * A server of your own that has the files of the Aviation Weather Center under the same paths, such
   * as `/data/cache/sigmets.cache.xml.gz`. It can be relative to the page.
   *
   * @defaultValue `https://aviationweather.gov`, which needs a `proxy` or a `fetcher`.
   */
  readonly base?: string | URL;
  /**
   * How often to load the weather, in minutes, and at least 1: the files are written once a minute.
   *
   * @defaultValue `5`
   */
  readonly refreshMinutes?: number;
}

/** A URL that the worker, whose own base is another one, can load. */
const complete = (url: string | URL): string => new URL(url, document.baseURI).href;

/**
 * Weather for aviation, for `use` of a `MapWorker`.
 *
 * @param options - Where the plugin is, its layers, and how to download.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the weather: the events say when it is there.
 *
 * @example
 * ```ts
 * const weather = await worker.use(
 *   avwx({ url: "/avwx.js", layers: ["sigmet"], proxy: "/proxy?url={url}" }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(weather);
 * ```
 */
export function avwx({
  url,
  layers,
  proxy,
  fetcher,
  projections,
  base,
  refreshMinutes,
}: AvwxOptions): ClientPlugin<PluginHandle<AvwxContract>> {
  return async (worker) =>
    worker.addPlugin<AvwxContract>({
      url,
      options: {
        layers,
        ...(proxy !== undefined && { proxy }),
        ...(fetcher !== undefined && { fetcher: complete(fetcher) }),
        ...(projections !== undefined && { projections: complete(projections) }),
        ...(base !== undefined && { base: complete(base) }),
        ...(refreshMinutes !== undefined && { refreshMinutes }),
      },
    });
}
