import {
  type FeatureSource,
  type InfoRequest,
  type LayerPlugin,
  type LegendEntry,
  type LegendRequest,
  type MapLayer,
  MapWorkerError,
  type PluginHost,
  type PluginImage,
  type RenderRequest,
  type RequestAnswer,
  type RequestMessage,
  type RequestType,
} from "@map-worker/core/plugin";
import type { FoundFeature } from "@map-worker/features";
import { DRAWABLE_CRSS } from "@map-worker/features/drawing";

import type { CapAlertsContract } from "../types.js";
import { AlertLayer } from "./alert-layer.js";
import { alertLegend } from "./legend.js";
import { downloader, importFetcher } from "./web.js";

type Found = CapAlertsContract["info"]["application/geo+json"];

const MINUTE = 60_000;

/** The plugin: loads the alerts, keeps them up to date, draws them, and lets protocols query them. */
export class CapAlertsPlugin implements LayerPlugin<CapAlertsContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<CapAlertsContract>;
  readonly #options: CapAlertsContract["options"];
  #layers: ReadonlyMap<string, AlertLayer> = new Map();

  constructor(host: PluginHost<CapAlertsContract>, options: CapAlertsContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the alerts, and does not wait for them. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher, refreshMinutes = 2 } = this.#options;
    if (!(refreshMinutes >= 1 && Number.isFinite(refreshMinutes))) {
      throw new RangeError("refreshMinutes has to be at least 1");
    }
    const download = downloader({
      proxy,
      fetcher: fetcher === undefined ? undefined : await importFetcher(fetcher),
    });
    this.#layers = new Map(
      layers.map((layer) => {
        const { name } = layer;
        const alerts = new AlertLayer({
          ...layer,
          download,
          everyMs: refreshMinutes * MINUTE,
          // A change can move the texts of other alerts, so it is not only where the change is.
          onChanged: () => this.#host.invalidate({ layer: name }),
          onStatus: (status) => this.#host.send({ type: "status", layer: name, status }),
        });
        return [name, alerts];
      }),
    );
    if (this.#layers.size !== layers.length) {
      throw new TypeError("Two layers have the same name");
    }
    for (const layer of this.#layers.values()) {
      layer.start();
    }
  }

  /** Stops loading. */
  dispose(): void {
    for (const layer of this.#layers.values()) {
      layer.stop();
    }
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    return [...this.#layers].map(([name, { title }]) => ({
      name,
      title,
      crs: DRAWABLE_CRSS,
      queryable: true,
    }));
  }

  /** Draws the alerts of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    return this.#layerOf(request.layer).render(request, signal);
  }

  /** Says what the colors and dashes mean. It is the same whatever is loaded. */
  legend(request: LegendRequest): readonly LegendEntry[] {
    // An unknown layer is an error here too.
    this.#layerOf(request.layer);
    return alertLegend(request);
  }

  /** Gives the alerts at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, i, j, featureCount: count } = request;
    const found = this.#layerOf(layer);
    const ids = await found.idsAt(request, { i, j, count }, signal);
    if (ids.length === 0) {
      return undefined;
    }
    const page = await found.store.query({ layer, ids, limit: ids.length }, signal);
    const features = page.features
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((feature): FoundFeature => ({ type: "Feature", ...feature }));
    return { type: "FeatureCollection", features };
  }

  /** The alerts, for protocols. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layers.get(layer)?.store.describe(layer),
    query: async (query, signal) => this.#layerOf(query.layer).store.query(query, signal),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).store.count(selection, signal),
  };

  /** Says how the loading goes, or loads now. */
  async onRequest(
    message: RequestMessage<CapAlertsContract, RequestType<CapAlertsContract>>,
  ): Promise<RequestAnswer<CapAlertsContract, RequestType<CapAlertsContract>>> {
    switch (message.type) {
      case "status":
        return this.#layerOf(message.layer).status;
      case "refresh": {
        const { layer } = message;
        const layers = layer === undefined ? [...this.#layers.values()] : [this.#layerOf(layer)];
        await Promise.all(layers.map(async (one) => one.refresh()));
        return undefined;
      }
    }
  }

  #layerOf(name: string): AlertLayer {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }
}
