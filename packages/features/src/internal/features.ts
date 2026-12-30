import type { ClientPlugin, PluginHandle } from "@map-worker/core";

import type { FeatureLayer, FeaturesContract } from "../types.js";

/** The options of {@link features}. */
export interface FeaturesOptions {
  /** The URL of a module of yours whose default export is that of `@map-worker/features/plugin`. */
  readonly url: string | URL;
  /** The layers. All of them are in one store, so they can be edited together. */
  readonly layers: readonly FeatureLayer[];
  /**
   * Saves the features in this browser, under this name. The `data` of a layer is then only for the
   * first time: later, the layer has what was saved. One worker at a time can have a name, also
   * when the application is open in several tabs.
   *
   * @defaultValue None: edits are gone when the worker ends.
   */
  readonly persist?: string;
  /**
   * The URL of a module of yours whose default export is of the type `Projections`, to draw in other
   * coordinate systems than web mercator and degrees. Its export `crs` lists them, such as
   * `["EPSG:5041"]`. The worker imports it, so it has to be a file of its own. Here, it can be
   * relative to the page.
   *
   * @defaultValue None.
   */
  readonly projections?: string | URL;
}

/** The layer with a URL that the worker, whose own base is another one, can load. */
function forWorker(layer: FeatureLayer): FeatureLayer {
  const { data } = layer;
  return typeof data === "string" || data instanceof URL
    ? { ...layer, data: new URL(data, document.baseURI).href }
    : layer;
}

/**
 * Layers of features, for `use` of a `MapWorker`.
 *
 * @param options - Where the plugin is, and its layers.
 * @returns What adds the plugin, and gives its handle to add its layers to protocols with.
 *
 * @example
 * ```ts
 * const parcels = await worker.use(
 *   features({ url: "/features.js", layers: [{ name: "parcels", data: "/parcels.geojson" }] }),
 * );
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(parcels);
 * ```
 */
export function features({
  url,
  layers,
  persist,
  projections,
}: FeaturesOptions): ClientPlugin<PluginHandle<FeaturesContract>> {
  return async (worker) =>
    worker.addPlugin<FeaturesContract>({
      url,
      options: {
        layers: layers.map(forWorker),
        ...(persist !== undefined && { persist }),
        ...(projections !== undefined && {
          projections: new URL(projections, document.baseURI).href,
        }),
      },
    });
}
