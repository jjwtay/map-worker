import {
  type BoundingBox,
  type FeatureSource,
  type InfoRequest,
  type LayerPlugin,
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
import {
  CLICK_TOLERANCE,
  DRAWABLE_CRSS,
  fromDegrees,
  projectionOf,
  resolutionOf,
  toDegrees,
  WEB_MERCATOR,
} from "@map-worker/features/drawing";

import type { AvwxContract, AvwxLayer, AvwxProduct } from "../types.js";
import { areasAt, drawAreas, reachOf } from "./area-drawing.js";
import { PRODUCTS } from "./products.js";
import type { DrawnReport } from "./report-layer.js";
import { downloader, importFetcher } from "./web.js";
import { WeatherLayer } from "./weather-layer.js";

type Found = AvwxContract["info"]["application/geo+json"];

const MINUTE = 60_000;
/** With more changes than this, all images of the layer are drawn again. */
const MOST_AREAS = 50;

function layerOf(layer: AvwxProduct | AvwxLayer): AvwxLayer {
  const { product, ...more } = typeof layer === "string" ? { product: layer } : layer;
  if (!Object.hasOwn(PRODUCTS, product)) {
    const known = Object.keys(PRODUCTS).join(", ");
    throw new TypeError(`There is no product "${product}". There are: ${known}`);
  }
  return { product, ...more };
}

/** The plugin: loads the weather, keeps it up to date, draws it, and lets protocols query it. */
export class AvwxPlugin implements LayerPlugin<AvwxContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<AvwxContract>;
  readonly #options: AvwxContract["options"];
  #layers: ReadonlyMap<string, WeatherLayer> = new Map();
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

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
        const { name = layer.product } = layer;
        const weather = new WeatherLayer(layer, {
          download,
          base,
          everyMs: refreshMinutes * MINUTE,
          onChanged: (boxes) => this.#invalidate(weather, boxes),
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
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    const layer = this.#layerOf(request.layer);
    const margin = reachOf(layer.reports.reports);
    return drawAreas(await this.#drawnIn(request, request.bbox, margin, signal), request, signal);
  }

  /** Gives the reports at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, bbox, width, height, i, j, featureCount: count } = request;
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const pixel = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const { reports } = this.#layerOf(layer);
    const margin = reachOf(reports.reports) + CLICK_TOLERANCE;
    const near = await this.#drawnIn(request, pixel, margin, signal);
    const ids = areasAt(near, request, { i, j, count });
    if (ids.length === 0) {
      return undefined;
    }
    const page = await reports.store.query({ layer, ids, limit: ids.length }, signal);
    const features = page.features
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((feature): FoundFeature => ({ type: "Feature", ...feature }));
    return { type: "FeatureCollection", features };
  }

  /** The reports, for protocols. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layers.get(layer)?.reports.store.describe(layer),
    query: async (query, signal) => this.#layerOf(query.layer).reports.store.query(query, signal),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).reports.store.count(selection, signal),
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

  #layerOf(name: string): WeatherLayer {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }

  /** The reports in a box of a map, or up to `margin` pixels of the page from it. */
  async #drawnIn(
    request: RenderRequest,
    bbox: BoundingBox,
    margin: number,
    signal: AbortSignal,
  ): Promise<readonly DrawnReport[]> {
    const box = toDegrees(projectionOf(request.crs), bbox, margin * resolutionOf(request));
    return this.#layerOf(request.layer).reports.drawnIn(box, signal);
  }

  #invalidate({ reports }: WeatherLayer, boxes: readonly BoundingBox[]): void {
    const layer = reports.name;
    if (boxes.length > MOST_AREAS) {
      this.#host.invalidate({ layer });
      return;
    }
    const projection = projectionOf(WEB_MERCATOR);
    for (const bbox of boxes) {
      // A text can reach past its area, the furthest in the coarsest image. It only has room there
      // when it is not larger than the area, so the size of that is enough.
      const [west, south, east, north] = fromDegrees(projection, bbox, 0);
      const margin = Math.max(east - west, north - south) / 2 + 4 * this.#coarsest;
      this.#host.invalidate({
        layer,
        crs: WEB_MERCATOR,
        bbox: fromDegrees(projection, bbox, margin),
      });
    }
  }
}
