import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { CapAlertsContract, CapAlertsLayer } from "../types.js";

/** The options of {@link capAlerts}. */
export interface CapAlertsOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/cap-alerts/plugin`. */
  readonly url: string | URL;
  /** The layers, each with a feed. The addresses in them can be relative to the page. */
  readonly layers: readonly CapAlertsLayer[];
  /**
   * The address of a proxy, for agencies that do not allow requests of a page (CORS), which are most:
   * a complete one, or one that begins with `/`. It has `{url}` where the link goes, such as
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
   * How often to load the feed, in minutes, and at least 1. Only new alerts are loaded with it.
   *
   * @defaultValue `2`
   */
  readonly refreshMinutes?: number;
}

/** A URL that the worker, whose own base is another one, can load. */
const complete = (url: string | URL): string => new URL(url, document.baseURI).href;

/**
 * Public alerts, such as weather warnings, for `use` of a `MapWorker`. **It is not a way to be
 * warned:** alerts can be late, missing or without a shape.
 *
 * @param options - Where the plugin is, its layers, and how to download.
 * @returns What adds the plugin, and gives its handle, for requests and to add its layers to
 * protocols with. It does not wait for the alerts: the events say when they are there.
 *
 * @example
 * ```ts
 * const alerts = await worker.use(
 *   capAlerts({
 *     url: "/cap-alerts.js",
 *     layers: [{ name: "warnings", feed: "https://api.weather.gov/alerts/active.atom" }],
 *   }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(alerts);
 * ```
 */
export function capAlerts({
  url,
  layers,
  proxy,
  fetcher,
  projections,
  refreshMinutes,
}: CapAlertsOptions): ClientPlugin<PluginHandle<CapAlertsContract>> {
  return async (worker) =>
    worker.addPlugin<CapAlertsContract>({
      url,
      options: {
        layers: layers.map(({ feed, shapes, ...layer }) => ({
          ...layer,
          feed: complete(feed),
          ...(shapes !== undefined && {
            shapes: Object.fromEntries(
              Object.entries(shapes).map(([kind, file]) => [kind, complete(file)]),
            ),
          }),
        })),
        ...(proxy !== undefined && { proxy }),
        ...(fetcher !== undefined && { fetcher: complete(fetcher) }),
        ...(projections !== undefined && { projections: complete(projections) }),
        ...(refreshMinutes !== undefined && { refreshMinutes }),
      },
    });
}
