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

import type { AvwxContract, AvwxLayer, AvwxProduct } from "../types.js";
import { openLayer, PRODUCTS } from "./products.js";
import { downloader, importFetcher } from "./web.js";
import type { WeatherSource } from "./weather-layer.js";

type Found = AvwxContract["info"]["application/geo+json"];

const MINUTE = 60_000;

function layerOf(layer: AvwxProduct | AvwxLayer): AvwxLayer {
  const whole: AvwxLayer = typeof layer === "string" ? { product: layer } : layer;
  if (!PRODUCTS.includes(whole.product)) {
    throw new TypeError(
      `There is no product "${whole.product}". There are: ${PRODUCTS.join(", ")}`,
    );
  }
  return whole;
}

/** The plugin: loads the weather, keeps it up to date, draws it, and lets protocols query it. */
export class AvwxPlugin implements LayerPlugin<AvwxContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<AvwxContract>;
  readonly #options: AvwxContract["options"];
  #layers: ReadonlyMap<string, WeatherSource> = new Map();

  constructor(host: PluginHost<AvwxContract>, options: AvwxContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the weather, and does not wait for it. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher, base, refreshMinutes = 5 } = this.#options;
    if (!(refreshMinutes >= 1 && Number.isFinite(refreshMinutes))) {
      throw new RangeError("refreshMinutes has to be at least 1");
    }
    const download = downloader({
      proxy,
      fetcher: fetcher === undefined ? undefined : await importFetcher(fetcher),
    });
    this.#layers = new Map(
      layers.map(layerOf).map((layer) => {
        const { product, name = product, title } = layer;
        const weather = openLayer(layer, {
          product,
          name,
          title,
          download,
          base,
          everyMs: refreshMinutes * MINUTE,
          // A change can move the texts of other reports, so it is not only where the change is.
          onChanged: () => this.#host.invalidate({ layer: name }),
          onStatus: (status) => this.#host.send({ type: "status", layer: name, status }),
        });
        return [name, weather];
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

  /** Draws the reports of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    return this.#layerOf(request.layer).render(request, signal);
  }

  /** Says what the colors and symbols of a layer mean. It is the same whatever is loaded. */
  legend(request: LegendRequest): readonly LegendEntry[] {
    return this.#layerOf(request.layer).legend(request);
  }

  /** Gives the reports at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, i, j, featureCount: count } = request;
    const weather = this.#layerOf(layer);
    const ids = await weather.idsAt(request, { i, j, count }, signal);
    if (ids.length === 0) {
      return undefined;
    }
    const page = await weather.store.query({ layer, ids, limit: ids.length }, signal);
    const features = page.features
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((feature): FoundFeature => ({ type: "Feature", ...feature }));
    return { type: "FeatureCollection", features };
  }

  /** The reports, for protocols. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layers.get(layer)?.store.describe(layer),
    query: async (query, signal) => this.#layerOf(query.layer).store.query(query, signal),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).store.count(selection, signal),
  };

  /** Says how the loading goes, or loads now. */
  async onRequest(
    message: RequestMessage<AvwxContract, RequestType<AvwxContract>>,
  ): Promise<RequestAnswer<AvwxContract, RequestType<AvwxContract>>> {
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

  #layerOf(name: string): WeatherSource {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }
}
