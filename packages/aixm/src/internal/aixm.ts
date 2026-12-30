import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { AixmContract, AixmFile, AixmLayer } from "../types.js";

/** The options of {@link aixm}. */
export interface AixmOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/aixm/plugin`. */
  readonly url: string | URL;
  /** The layers. Each has some of the types of features, from all files. */
  readonly layers: readonly AixmLayer[];
  /**
   * The files that it begins with. Here, their URLs can be relative to the page. They belong to all
   * layers, since one file has features of many types, and a NOTAM changes what is in another file.
   *
   * @defaultValue None: they can be added later, with the request `load`.
   */
  readonly files?: readonly AixmFile[];
  /**
   * The moment that is shown, since a file can have several states of a feature, and NOTAMs are only
   * for a time. The request `date` changes it.
   *
   * @defaultValue None: it is now, and the map changes by itself when something begins or ends.
   */
  readonly date?: Date;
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
   * The most bytes that a file can have, unpacked. One with more fails.
   *
   * @defaultValue `1_000_000_000`
   */
  readonly maxBytes?: number;
}

/** The file with a URL that the worker, whose own base is another one, can load. */
function forWorker(file: AixmFile): AixmFile {
  const { data } = file;
  return typeof data === "string" ? { ...file, data: new URL(data, document.baseURI).href } : file;
}

/**
 * Aeronautical data in AIXM, for `use` of a `MapWorker`: airspaces, routes, navaids, airports,
 * obstacles, and digital NOTAMs that change them. **Not for navigation.**
 *
 * @param options - Where the plugin is, its layers and its files.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the files: the events say how far they are.
 *
 * @example
 * ```ts
 * const data = await worker.use(
 *   aixm({
 *     url: "/aixm.js",
 *     files: [{ id: "donlon", data: "/donlon.xml" }],
 *     layers: [
 *       { name: "airspaces", types: ["Airspace"] },
 *       { name: "navaids", types: ["Navaid", "DesignatedPoint"] },
 *     ],
 *   }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(data);
 * ```
 */
export function aixm({
  url,
  layers,
  files,
  date,
  proxy,
  fetcher,
  projections,
  maxBytes,
}: AixmOptions): ClientPlugin<PluginHandle<AixmContract>> {
  return async (worker) =>
    worker.addPlugin<AixmContract>({
      url,
      options: {
        layers,
        ...(files !== undefined && { files: files.map(forWorker) }),
        ...(date !== undefined && { date }),
        ...(proxy !== undefined && { proxy }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
        ...(projections !== undefined && {
          projections: new URL(projections, document.baseURI).href,
        }),
        ...(maxBytes !== undefined && { maxBytes }),
      },
    });
}
