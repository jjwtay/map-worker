import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { GpxContract, GpxFile, GpxLayer } from "../types.js";

/** The options of {@link gpx}. */
export interface GpxOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/gpx/plugin`. */
  readonly url: string | URL;
  /** The layers. Here, the URLs of their files can be relative to the page. */
  readonly layers: readonly GpxLayer[];
  /**
   * The address of a proxy, for downloads from sites that do not allow requests of the page (CORS):
   * a complete one, or one that begins with `/`. It has `{url}` where the link goes, such as
   * `https://example.com/proxy?url={url}`. The proxy sees every file that is loaded through it.
   * The website of the page itself does not need it, so its files are loaded without it.
   *
   * @defaultValue None: the browser loads all files itself.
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
   * The change in meters from which the elevation goes up or down, for the fields `gain` and `loss`.
   * Smaller changes count once they add up to it. The elevation of GPS varies by some meters when
   * nothing moves, which would add up to a climb that nobody made.
   *
   * @defaultValue `3`
   */
  readonly minElevationChange?: number;
  /**
   * The most bytes that a file can have, unpacked. One with more fails.
   *
   * @defaultValue `250_000_000`
   */
  readonly maxBytes?: number;
}

/** The file with a URL that the worker, whose own base is another one, can load. */
function forWorker(file: GpxFile): GpxFile {
  const { data } = file;
  return typeof data === "string" ? { ...file, data: new URL(data, document.baseURI).href } : file;
}

/**
 * GPX files, for `use` of a `MapWorker`. A layer has any number of them.
 *
 * @param options - Where the plugin is, and its layers.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the files: the events say how far they are.
 *
 * @example
 * ```ts
 * const rides = await worker.use(
 *   gpx({
 *     url: "/gpx.js",
 *     layers: [{ name: "rides", files: [{ id: "monday", data: "/monday.gpx" }] }],
 *   }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(rides);
 * ```
 */
export function gpx({
  url,
  layers,
  proxy,
  fetcher,
  projections,
  minElevationChange,
  maxBytes,
}: GpxOptions): ClientPlugin<PluginHandle<GpxContract>> {
  return async (worker) =>
    worker.addPlugin<GpxContract>({
      url,
      options: {
        layers: layers.map((layer) => ({
          ...layer,
          ...(layer.files !== undefined && { files: layer.files.map(forWorker) }),
        })),
        ...(proxy !== undefined && { proxy }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
        ...(projections !== undefined && {
          projections: new URL(projections, document.baseURI).href,
        }),
        ...(minElevationChange !== undefined && { minElevationChange }),
        ...(maxBytes !== undefined && { maxBytes }),
      },
    });
}
