/** The plugin: keeps shapefiles in the worker, and draws them. */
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
import {
  CLICK_TOLERANCE,
  DRAWABLE_CRSS,
  drawShapes,
  farthest,
  shapesAt,
  SeenArea,
  SeenDots,
} from "@map-worker/features/drawing";

import type { NamedStyle } from "@map-worker/features";

import type { ShapefileContract, ShapefileLayer } from "../types.js";
import { Budget } from "./budget.js";
import { Layer } from "./layer.js";
import type { Shared } from "./loaded-file.js";
import { importFunction } from "./modules.js";
import { Web } from "./web.js";

type Found = ShapefileContract["info"]["application/geo+json"];
type Answer = RequestAnswer<ShapefileContract, RequestType<ShapefileContract>>;

const MAX_BYTES = 250_000_000;
const CACHE_BYTES = 200_000_000;
/** How often the page hears how far a layer is, in milliseconds. */
const PROGRESS = 200;

/** The plugin: loads shapefiles in the worker, draws them, and says what is at a pixel. */
export class ShapefilePlugin implements LayerPlugin<ShapefileContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<ShapefileContract>;
  readonly #options: ShapefileContract["options"];
  readonly #layers = new Map<string, Layer>();
  #shared: Shared;

  constructor(host: PluginHost<ShapefileContract>, options: ShapefileContract["options"]) {
    this.#host = host;
    this.#options = options;
    const { maxBytes = MAX_BYTES, cacheBytes = CACHE_BYTES } = options ?? {};
    this.#shared = { web: new Web(), budget: new Budget(cacheBytes), maxBytes };
  }

  /** Begins to load the layers of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { layers = [], proxy, ...urls } = this.#options ?? {};
    const [fetcher, projector] = await Promise.all([
      importFunction("fetcher", urls.fetcher),
      importFunction("projector", urls.projector),
    ]);
    this.#shared = { ...this.#shared, web: new Web({ proxy, fetcher }), projector };
    for (const layer of layers.map((source) => this.#add(source))) {
      layer.start();
    }
  }

  /** The layers, in the order in which they were added. */
  layers(): readonly MapLayer[] {
    return Array.from(this.#layers.values(), ({ name, title, styles, status }) => ({
      name,
      title,
      crs: DRAWABLE_CRSS,
      queryable: true,
      styles,
      ...(status.type === "loaded" && status.bbox !== undefined && { bounds: status.bbox }),
    }));
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const layer of this.#layers.values()) {
      layer.stop();
    }
  }

  /** Draws a layer, as far as it is loaded. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const layer = this.#layerOf(request.layer);
    const style = layer.styleAt(request);
    const area = new SeenArea(request, request.bbox, farthest(style.looks));
    const shapes = await layer.shapes(request, style, area, signal, new SeenDots());
    return drawShapes(shapes, style.looks, request, signal);
  }

  /** Says what the styles of a layer mean, with the titles of its rules. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    return this.#layerOf(request.layer).legend(request, signal);
  }

  /** Gives the records at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { bbox, width, height, i, j, featureCount } = request;
    const layer = this.#layerOf(request.layer);
    const style = layer.styleAt(request);
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const pixel = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const area = new SeenArea(request, pixel, farthest(style.looks) + CLICK_TOLERANCE);
    const near = await layer.shapes(request, style, area, signal);
    // A multipatch has several shapes with the same id, so all are looked at before counting them.
    const all = shapesAt(near, style.looks, request, { i, j, count: near.length });
    const ids = [...new Set(all)].slice(0, featureCount);
    if (ids.length === 0) {
      return undefined;
    }
    const features = await layer.records(request, ids, signal);
    return features.length === 0 ? undefined : { type: "FeatureCollection", features };
  }

  /** The records, for WFS. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layerOf(layer).description,
    query: async (query, signal) =>
      this.#layerOf(query.layer).withRecords(
        async (records) => records.query(query, signal),
        signal,
      ),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).withRecords(
        async (records) => records.count(selection, signal),
        signal,
      ),
  };

  /** Answers the page. */
  onRequest(
    message: RequestMessage<ShapefileContract, RequestType<ShapefileContract>>,
  ): Answer | Promise<Answer> {
    switch (message.type) {
      case "load":
        return this.#load(message.layer);
      case "remove":
        return this.#remove(message.layer);
      case "styles":
        return this.#restyle(message.layer, message.styles);
      case "status":
        return this.#layerOf(message.layer).status;
    }
  }

  #add(source: ShapefileLayer): Layer {
    const { name } = source;
    if (this.#layers.has(name)) {
      throw new MapWorkerError("DuplicateLayer", `There is a layer "${name}" already`, name);
    }
    for (const { data } of source.levels ?? [source]) {
      if (typeof data === "string" && !URL.canParse(data)) {
        throw new TypeError(`"${data}" is not a complete address, which the worker needs`);
      }
    }
    let last = 0;
    const layer: Layer = new Layer(source, this.#shared, (isNew) => {
      const now = performance.now();
      if (this.#layers.get(name) === layer && (isNew || now - last > PROGRESS)) {
        last = now;
        if (isNew) {
          this.#host.invalidate({ layer: name });
          // Its bounds and fields are known now.
          this.#host.layersChanged();
        }
        this.#host.send({ type: "status", layer: name, status: layer.status });
      }
    });
    this.#layers.set(name, layer);
    return layer;
  }

  #load(source: ShapefileLayer): void {
    const layer = this.#add(source);
    try {
      this.#host.layersChanged();
    } catch (error) {
      // Another plugin has a layer with this name.
      this.#layers.delete(layer.name);
      throw error;
    }
    layer.start();
  }

  #remove(name: string): void {
    this.#layerOf(name).stop();
    this.#layers.delete(name);
    this.#host.layersChanged();
  }

  async #restyle(name: string, styles: readonly NamedStyle[]): Promise<void> {
    const layer = this.#layerOf(name);
    await layer.restyle(styles);
    // It can be gone by now, or another one can have its name.
    if (this.#layers.get(name) === layer) {
      this.#host.invalidate({ layer: name });
      this.#host.layersChanged();
    }
  }

  #layerOf(name: string): Layer {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }
}
