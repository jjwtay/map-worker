import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { ShapefileContract, ShapefileLayer } from "../types.js";

/** The options of {@link shapefile}. */
export interface ShapefileOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/shapefile/plugin`. */
  readonly url: string | URL;
  /**
   * The layers to begin with. Here, their URLs can be relative to the page.
   *
   * @defaultValue None: they can be added later, with the request `load`.
   */
  readonly layers?: readonly ShapefileLayer[];
  /**
   * The address of a proxy, for downloads from sites that do not allow requests of the page (CORS):
   * a complete one, or one that begins with `/`. It has `{url}` where the link goes, such as
   * `https://example.com/proxy?url={url}`. The proxy sees every link that is loaded through it.
   *
   * @defaultValue None: the browser loads all links itself.
   */
  readonly proxy?: string;
  /**
   * The URL of a module of yours whose default export is a `ShapefileFetcher`, in place of `proxy`.
   * The worker imports it, so it has to be a file of its own. Here, it can be relative to the page.
   *
   * @defaultValue None.
   */
  readonly fetcher?: string | URL;
  /**
   * The most bytes that the files of a layer can have together, unpacked. A layer with more fails.
   *
   * @defaultValue `250_000_000`
   */
  readonly maxBytes?: number;
}

/** The layer with a URL that the worker, whose own base is another one, can load. */
function forWorker(layer: ShapefileLayer): ShapefileLayer {
  const { data } = layer;
  return typeof data === "string"
    ? { ...layer, data: new URL(data, document.baseURI).href }
    : layer;
}

/**
 * Shapefiles, for `use` of a `MapWorker`. Each is one layer.
 *
 * @param options - Where the plugin is, and its layers.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with.
 *
 * @example
 * ```ts
 * const roads = await worker.use(
 *   shapefile({ url: "/shapefile.js", layers: [{ name: "roads", data: "/roads.shp" }] }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(roads);
 * ```
 */
export function shapefile({
  url,
  layers = [],
  proxy,
  fetcher,
  maxBytes,
}: ShapefileOptions): ClientPlugin<PluginHandle<ShapefileContract>> {
  return async (worker) =>
    worker.addPlugin<ShapefileContract>({
      url,
      options: {
        layers: layers.map(forWorker),
        ...(proxy !== undefined && { proxy }),
        ...(maxBytes !== undefined && { maxBytes }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
      },
    });
}
