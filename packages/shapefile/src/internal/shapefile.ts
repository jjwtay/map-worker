import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { ShapefileContract, ShapefileData, ShapefileLayer } from "../types.js";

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
   * The website of the page itself does not need it, so its files are loaded without it.
   *
   * @defaultValue None: the browser loads all links itself.
   */
  readonly proxy?: string;
  /**
   * The URL of a module of yours whose default export is a `Fetcher`, in place of `proxy`.
   * The worker imports it, so it has to be a file of its own. Here, it can be relative to the page.
   * It gets every link, also those of the website of the page, but for `data:` and `blob:`.
   *
   * @defaultValue None.
   */
  readonly fetcher?: string | URL;
  /**
   * The URL of a module of yours whose default export is of the type `Projections`, for files that are
   * neither in degrees nor in web mercator, and to draw in other coordinate systems than these. Its
   * export `crs` lists those to draw in, such as `["EPSG:5041"]`. The worker imports it, so it has to
   * be a file of its own. Here, it can be relative to the page.
   *
   * @defaultValue None: a layer with such a file fails.
   */
  readonly projections?: string | URL;
  /**
   * The most bytes that a shapefile can have that is loaded whole, all of its files together and
   * unpacked: one in a zip, or on a server that has no parts. A layer with more fails.
   *
   * @defaultValue `250_000_000`
   */
  readonly maxBytes?: number;
  /**
   * How much of the shapes of large files stays in memory, in bytes, for all layers together. An
   * image that needs more is still complete, but the next one reads them again.
   *
   * @defaultValue `200_000_000`
   */
  readonly cacheBytes?: number;
}

/** The same with a URL that the worker, whose own base is another one, can load. */
function complete<T extends ShapefileData>(source: T): T {
  const { data } = source;
  return typeof data === "string"
    ? { ...source, data: new URL(data, document.baseURI).href }
    : source;
}

function forWorker(layer: ShapefileLayer): ShapefileLayer {
  return layer.levels === undefined
    ? complete(layer)
    : { ...layer, levels: layer.levels.map(complete) };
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
  projections,
  maxBytes,
  cacheBytes,
}: ShapefileOptions): ClientPlugin<PluginHandle<ShapefileContract>> {
  return async (worker) =>
    worker.addPlugin<ShapefileContract>({
      url,
      options: {
        layers: layers.map(forWorker),
        ...(proxy !== undefined && { proxy }),
        ...(maxBytes !== undefined && { maxBytes }),
        ...(cacheBytes !== undefined && { cacheBytes }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
        ...(projections !== undefined && {
          projections: new URL(projections, document.baseURI).href,
        }),
      },
    });
}
