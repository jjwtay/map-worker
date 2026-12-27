import type {
  FeatureSource,
  InfoRequest,
  LayerPlugin,
  MapLayer,
  PluginHost,
  PluginImage,
  RenderRequest,
} from "@map-worker/core/plugin";

import type { FeatureStore, Shape } from "../store-types.js";
import type { FeaturesContract, FeatureStyle, FoundFeature } from "../types.js";
import { MemoryStore } from "./memory-store.js";
import { CRSS, fromDegrees, projectionOf, toDegrees, WEB_MERCATOR } from "./projection.js";
import { readLayer } from "./read-data.js";
import { clickReachOf, drawShapes, lookOf, reachOf, resolutionOf, shapesAt } from "./renderer.js";
import { SavedStore } from "./saved-store.js";

type Found = FeaturesContract["info"]["application/geo+json"];

/** The plugin: draws the layers of a store, and lets protocols query and edit them. */
export class FeaturesPlugin implements LayerPlugin<FeaturesContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<FeaturesContract>;
  readonly #options: FeaturesContract["options"];
  readonly #looks: ReadonlyMap<string, Required<FeatureStyle>>;
  #store: FeatureStore = new MemoryStore([]);
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

  constructor(host: PluginHost<FeaturesContract>, options: FeaturesContract["options"]) {
    this.#host = host;
    this.#options = options;
    this.#looks = new Map(options.layers.map(({ name, style }) => [name, lookOf(style)]));
  }

  /** Loads the data of all layers, or what was saved of them. */
  async init(): Promise<void> {
    const { layers, persist } = this.#options;
    this.#store =
      persist === undefined
        ? new MemoryStore(await Promise.all(layers.map(readLayer)))
        : await SavedStore.open(persist, layers);
  }

  /** Lets others have what is saved. */
  dispose(): void {
    this.#store.close?.().catch(() => {});
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    return this.#options.layers.map(({ name, title = name }) => ({
      name,
      title,
      crs: CRSS,
      queryable: true,
    }));
  }

  /** Draws the features of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const look = this.#lookOf(request.layer);
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    return drawShapes(await this.#shapes(request, reachOf(look), signal), look, request, signal);
  }

  /** Gives the features at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, i, j, featureCount: count } = request;
    const look = this.#lookOf(layer);
    const [west, , , north] = request.bbox;
    const [width, height] = [
      (request.bbox[2] - west) / request.width,
      (north - request.bbox[1]) / request.height,
    ];
    const bbox = [
      west + i * width,
      north - (j + 1) * height,
      west + (i + 1) * width,
      north - j * height,
    ] as const;
    const reach = clickReachOf(look) * resolutionOf(request);
    const box = toDegrees(projectionOf(request.crs), bbox, reach);
    const [near = []] = await this.#store.shapes(layer, [box], signal);
    const ids = shapesAt(near, look, request, { i, j, count });
    if (ids.length === 0) {
      return undefined;
    }
    const page = await this.#store.query({ layer, ids, limit: ids.length }, signal);
    const features = page.features
      .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .map((feature): FoundFeature => ({ type: "Feature", ...feature }));
    return { type: "FeatureCollection", features };
  }

  /** The features of the layers, for protocols. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#store.describe(layer),
    query: async (query, signal) => this.#store.query(query, signal),
    count: async (selection, signal) => this.#store.count(selection, signal),
    edit: async (edits) => {
      const { ids, changed } = await this.#store.edit(edits);
      const projection = projectionOf(WEB_MERCATOR);
      for (const { layer, bbox } of changed) {
        // A line or a point reaches into the images beside it, the furthest in the coarsest one.
        const margin = reachOf(this.#lookOf(layer)) * this.#coarsest;
        this.#host.invalidate({
          layer,
          crs: WEB_MERCATOR,
          bbox: fromDegrees(projection, bbox, margin),
        });
      }
      return { ids };
    },
  };

  async #shapes(
    request: RenderRequest,
    reach: number,
    signal: AbortSignal,
  ): Promise<readonly Shape[]> {
    const { layer, crs, bbox } = request;
    const box = toDegrees(projectionOf(crs), bbox, reach * resolutionOf(request));
    const [shapes = []] = await this.#store.shapes(layer, [box], signal);
    return shapes;
  }

  #lookOf(layer: string): Required<FeatureStyle> {
    return this.#looks.get(layer) ?? lookOf();
  }
}
