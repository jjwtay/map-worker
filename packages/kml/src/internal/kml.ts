import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { KmlContract, KmlFile } from "../types.js";

/** The options of {@link kml}. */
export interface KmlOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/kml/plugin`. */
  readonly url: string | URL;
  /**
   * The files to begin with. Here, their URLs can be relative to the page.
   *
   * @defaultValue None: they can be added later, with the request `load`.
   */
  readonly files?: readonly KmlFile[];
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
   * Whether the files that network links lead to are loaded: up to 100 for each file, and up to 5
   * levels away from it. With `false`, a file of a stranger cannot load other KML files.
   *
   * @defaultValue `true`
   */
  readonly networkLinks?: boolean;
}

/** The file with a URL that the worker, whose own base is another one, can load. */
function forWorker(file: KmlFile): KmlFile {
  const { data } = file;
  return typeof data === "string" ? { ...file, data: new URL(data, document.baseURI).href } : file;
}

/**
 * KML and KMZ files, for `use` of a `MapWorker`. Each is one layer.
 *
 * @param options - Where the plugin is, and its files.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the files: the events say how far they are.
 *
 * @example
 * ```ts
 * const storms = await worker.use(
 *   kml({ url: "/kml.js", files: [{ name: "ian", title: "Hurricane Ian", data: "/ian.kmz" }] }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(storms);
 * ```
 */
export function kml({
  url,
  files = [],
  proxy,
  fetcher,
  networkLinks,
}: KmlOptions): ClientPlugin<PluginHandle<KmlContract>> {
  return async (worker) =>
    worker.addPlugin<KmlContract>({
      url,
      options: {
        files: files.map(forWorker),
        ...(proxy !== undefined && { proxy }),
        ...(networkLinks !== undefined && { networkLinks }),
        ...(fetcher !== undefined && { fetcher: new URL(fetcher, document.baseURI).href }),
      },
    });
}
