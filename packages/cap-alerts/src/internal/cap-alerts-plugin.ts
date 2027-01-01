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

import type { CapAlertsContract } from "../types.js";
import { AlertLayer } from "./alert-layer.js";
import { alertLegend } from "./legend.js";

type Found = CapAlertsContract["info"]["application/geo+json"];

/** The plugin: loads the alerts, keeps them up to date, draws them, and lets protocols query them. */
export class CapAlertsPlugin implements LayerPlugin<CapAlertsContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<CapAlertsContract>;
  readonly #options: CapAlertsContract["options"];
  #layers = new LiveLayers<AlertLayer>();

  constructor(host: PluginHost<CapAlertsContract>, options: CapAlertsContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the alerts, and does not wait for them. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher, projections, refreshMinutes = 2 } = this.#options;
    const everyMs = refreshTime(refreshMinutes);
    const [web, systems] = await Promise.all([
      Web.open({ proxy, fetcher }),
      MapSystems.open(projections),
    ]);
    this.#layers = new LiveLayers(
      layers.map((layer) => {
        const { name } = layer;
        return new AlertLayer({
          ...layer,
          web,
          everyMs,
          // A change can move the texts of other alerts, so it is not only where the change is.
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

  /** Draws the alerts of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    return this.#layers.render(request, signal);
  }

  /** Gives the texts of a layer as data. */
  async labels(request: LabelRequest): Promise<readonly PlacedLabel[]> {
    return this.#layers.labels(request);
  }

  /** Says what the colors and dashes mean. It is the same whatever is loaded. */
  legend(request: LegendRequest): readonly LegendEntry[] {
    // An unknown layer is an error here too.
    this.#layers.get(request.layer);
    return alertLegend(request);
  }

  /** Gives the alerts at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    return this.#layers.featureInfo(request, signal);
  }

  /** The alerts, for protocols. They can only be read. */
  readonly features: FeatureSource = readableFeatures((layer) => this.#layers.get(layer).store);

  /** Says how the loading goes, or loads now. */
  async onRequest(
    message: RequestMessage<CapAlertsContract, RequestType<CapAlertsContract>>,
  ): Promise<RequestAnswer<CapAlertsContract, RequestType<CapAlertsContract>>> {
    switch (message.type) {
      case "status":
        return this.#layers.get(message.layer).status;
      case "refresh":
        return this.#layers.refresh(message.layer);
    }
  }
}
