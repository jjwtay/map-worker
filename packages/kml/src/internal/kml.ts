import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { KmlContract, KmlLayer } from "../types.js";

/** The options of {@link kml}. */
export interface KmlOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/kml/plugin`. */
  readonly url: string | URL;
  /**
   * The layers to begin with, with a file each. Here, their URLs can be relative to the page.
   *
   * @defaultValue None: they can be added later, with the request `load`.
   */
  readonly layers?: readonly KmlLayer[];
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
   * The URL of a module of yours whose default export is a `Fetcher`, in place of `proxy`. The
   * worker imports it, so it has to be a file of its own. Here, it can be relative to the page.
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
   * Whether the files that network links lead to are loaded: up to 100 for each file, and up to 5
   * levels away from it. With `false`, a file of a stranger cannot load other KML files.
   *
   * @defaultValue `true`
   */
  readonly networkLinks?: boolean;
  /**
   * The most bytes that a file can have, also one that a network link leads to: a KML file as it is
   * after it was unpacked, and a KMZ file as well as the KML in it. One with more fails.
   *
   * @defaultValue `1_500_000_000`
   */
  readonly maxBytes?: number;
}

/** The layer with a URL that the worker, whose own base is another one, can load. */
function forWorker(layer: KmlLayer): KmlLayer {
  const { data } = layer;
  return typeof data === "string"
    ? { ...layer, data: new URL(data, document.baseURI).href }
    : layer;
}

/**
 * KML and KMZ files, for `use` of a `MapWorker`. Each is one layer.
 *
 * @param options - Where the plugin is, and its layers.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the files: the events say how far they are.
 *
 * @example
 * ```ts
 * const storms = await worker.use(
 *   kml({ url: "/kml.js", layers: [{ name: "ian", title: "Hurricane Ian", data: "/ian.kmz" }] }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(storms);
 * ```
 */
export function kml({
  url,
  layers = [],
  proxy,
  fetcher,
  projections,
  networkLinks,
  maxBytes,
}: KmlOptions): ClientPlugin<PluginHandle<KmlContract>> {
  return async (worker) =>
    worker.addPlugin<KmlContract>({
      url,
      options: {
        layers: layers.map(forWorker),
        ...(proxy !== undefined && { proxy }),
        ...(networkLinks !== undefined && { networkLinks }),
        ...(maxBytes !== undefined && { maxBytes }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
        ...(projections !== undefined && {
          projections: new URL(projections, document.baseURI).href,
        }),
      },
    });
}
