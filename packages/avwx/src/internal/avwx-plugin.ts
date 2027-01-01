import type {
  FeatureSource,
  InfoRequest,
  LabelRequest,
  LayerPlugin,
  LegendEntry,
  LegendRequest,
  MapLayer,
  PlacedLabel,
  PluginHost,
  PluginImage,
  RenderRequest,
  RequestAnswer,
  RequestMessage,
  RequestType,
} from "@map-worker/core/plugin";
import { MapSystems } from "@map-worker/toolkit/drawing";
import { LiveLayers, refreshTime } from "@map-worker/toolkit/live";
import { Web } from "@map-worker/toolkit/loading";
import { readableFeatures } from "@map-worker/toolkit/store";

import type { AvwxContract, AvwxLayer, AvwxProduct } from "../types.js";
import { openLayer, PRODUCTS } from "./products.js";
import type { WeatherSource } from "./weather-layer.js";

type Found = AvwxContract["info"]["application/geo+json"];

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
  #layers = new LiveLayers<WeatherSource>();

  constructor(host: PluginHost<AvwxContract>, options: AvwxContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the weather, and does not wait for it. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher, projections, base, refreshMinutes = 5 } = this.#options;
    const everyMs = refreshTime(refreshMinutes);
    const [web, systems] = await Promise.all([
      Web.open({ proxy, fetcher }),
      MapSystems.open(projections),
    ]);
    this.#layers = new LiveLayers(
      layers.map(layerOf).map((layer) => {
        const { product, name = product, title } = layer;
        return openLayer(layer, {
          product,
          name,
          title,
          web,
          base,
          everyMs,
          // A change can move the texts of other reports, so it is not only where the change is.
          onChanged: () => this.#host.invalidate({ layer: name }),
          onStatus: (status) => this.#host.send({ type: "status", layer: name, status }),
        });
      }),
      systems,
    );
    this.#layers.start();
  }

  /** Stops loading. */
  dispose(): void {
    this.#layers.stop();
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    return this.#layers.list();
  }

  /** Draws the reports of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    return this.#layers.render(request, signal);
  }

  /** Gives the texts of a layer as data. */
  async labels(request: LabelRequest): Promise<readonly PlacedLabel[]> {
    return this.#layers.labels(request);
  }

  /** Says what the colors and symbols of a layer mean. It is the same whatever is loaded. */
  legend(request: LegendRequest): readonly LegendEntry[] {
    return this.#layers.get(request.layer).legend(request);
  }

  /** Gives the reports at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    return this.#layers.featureInfo(request, signal);
  }

  /** The reports, for protocols. They can only be read. */
  readonly features: FeatureSource = readableFeatures((layer) => this.#layers.get(layer).store);

  /** Says how the loading goes, or loads now. */
  async onRequest(
    message: RequestMessage<AvwxContract, RequestType<AvwxContract>>,
  ): Promise<RequestAnswer<AvwxContract, RequestType<AvwxContract>>> {
    switch (message.type) {
      case "status":
        return this.#layers.get(message.layer).status;
      case "refresh":
        return this.#layers.refresh(message.layer);
    }
  }
}
