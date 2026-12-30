/** The plugin: keeps shapefiles in the worker, and draws them. */
import {
  type FeatureSource,
  type InfoRequest,
  type LayerPlugin,
  type LegendEntry,
  type LegendRequest,
  type MapLayer,
  type PluginHost,
  type PluginImage,
  type RenderRequest,
  type RequestAnswer,
  type RequestMessage,
  type RequestType,
} from "@map-worker/core/plugin";
import type { NamedStyle } from "@map-worker/toolkit";
import {
  CLICK_TOLERANCE,
  drawShapes,
  drawWorlds,
  farthest,
  idsInWorlds,
  mapLayer,
  MapSystems,
  NamedLayers,
  pixelBox,
  SeenArea,
  SeenDots,
  shapesAt,
} from "@map-worker/toolkit/drawing";
import { checkAddress, Web } from "@map-worker/toolkit/loading";

import type { ShapefileContract, ShapefileLayer } from "../types.js";
import { Budget } from "./budget.js";
import { Layer } from "./layer.js";
import type { Shared } from "./open-file.js";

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
  readonly #layers = new NamedLayers<Layer>();
  #systems = new MapSystems();
  #shared: Shared;

  constructor(host: PluginHost<ShapefileContract>, options: ShapefileContract["options"]) {
    this.#host = host;
    this.#options = options;
    const { maxBytes = MAX_BYTES, cacheBytes = CACHE_BYTES } = options ?? {};
    this.#shared = { web: new Web(), budget: new Budget(cacheBytes), maxBytes };
  }

  /** Begins to load the layers of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { layers = [], proxy, fetcher, projections } = this.#options ?? {};
    const [web, systems] = await Promise.all([
      Web.open({ proxy, fetcher }),
      MapSystems.open(projections),
    ]);
    this.#shared = { ...this.#shared, web, projections: systems.projections };
    this.#systems = systems;
    this.#add(layers);
  }

  /** The layers, in the order in which they were added. */
  layers(): readonly MapLayer[] {
    const { names: crs } = this.#systems;
    return Array.from(this.#layers, ({ name, title, styles, status }) =>
      mapLayer({
        name,
        title,
        crs,
        styles,
        ...(status.type === "loaded" && status.bbox !== undefined && { bounds: status.bbox }),
      }),
    );
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const layer of this.#layers) {
      layer.stop();
    }
  }

  /** Draws a layer, as far as it is loaded. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const layer = this.#layers.get(request.layer);
    const view = this.#systems.viewOf(request);
    const style = layer.styleAt(view);
    return drawWorlds(view, async (world) => {
      const area = new SeenArea(world, world.bbox, farthest(style.looks));
      const shapes = await layer.shapes(world, style, area, signal, new SeenDots());
      return drawShapes(shapes, style.looks, world, signal);
    });
  }

  /** Says what the styles of a layer mean, with the titles of its rules. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    return this.#layers.get(request.layer).legend(request, signal);
  }

  /** Gives the records at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { i, j, featureCount } = request;
    const layer = this.#layers.get(request.layer);
    const view = this.#systems.viewOf(request);
    const style = layer.styleAt(view);
    const ids = await idsInWorlds(view, featureCount, async (world, most) => {
      const margin = farthest(style.looks) + CLICK_TOLERANCE;
      const area = new SeenArea(world, pixelBox(world), margin);
      const near = await layer.shapes(world, style, area, signal);
      // A multipatch has several shapes with the same id, so all are looked at before counting them.
      const all = shapesAt(near, style.looks, world, { i, j, count: near.length });
      return [...new Set(all)].slice(0, most);
    });
    if (ids.length === 0) {
      return undefined;
    }
    const features = await layer.records(view, ids, signal);
    return features.length === 0 ? undefined : { type: "FeatureCollection", features };
  }

  /** The records, for WFS. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layers.get(layer).description,
    query: async (query, signal) =>
      this.#layers
        .get(query.layer)
        .withRecords(async (records) => records.query(query, signal), signal),
    count: async (selection, signal) =>
      this.#layers
        .get(selection.layer)
        .withRecords(async (records) => records.count(selection, signal), signal),
  };

  /** Answers the page. */
  onRequest(
    message: RequestMessage<ShapefileContract, RequestType<ShapefileContract>>,
  ): Answer | Promise<Answer> {
    switch (message.type) {
      case "load":
        return this.#add(message.layers, () => this.#host.layersChanged());
      case "remove":
        return this.#remove(message.layer);
      case "styles":
        return this.#restyle(message.layer, message.styles);
      case "status":
        return this.#layers.get(message.layer).status;
    }
  }

  /** Adds all of the layers and begins to load them, or none and throws. */
  #add(sources: readonly ShapefileLayer[], changed?: () => void): void {
    const layers = sources.map((source) => this.#layerOf(source));
    this.#layers.addAll(layers, changed);
    for (const layer of layers) {
      layer.start();
    }
  }

  #layerOf(source: ShapefileLayer): Layer {
    const { name } = source;
    for (const { data } of source.levels ?? [source]) {
      checkAddress(data);
    }
    let last = 0;
    const layer: Layer = new Layer(source, this.#shared, (isNew) => {
      const now = performance.now();
      if (this.#layers.includes(layer) && (isNew || now - last > PROGRESS)) {
        last = now;
        if (isNew) {
          this.#host.invalidate({ layer: name });
          // Its bounds and fields are known now.
          this.#host.layersChanged();
        }
        this.#host.send({ type: "status", layer: name, status: layer.status });
      }
    });
    return layer;
  }

  #remove(name: string): void {
    this.#layers.remove(name).stop();
    this.#host.layersChanged();
  }

  async #restyle(name: string, styles: readonly NamedStyle[]): Promise<void> {
    const layer = this.#layers.get(name);
    await layer.restyle(styles);
    // It can be gone by now, or another one can have its name.
    if (this.#layers.includes(layer)) {
      this.#host.invalidate({ layer: name });
      this.#host.layersChanged();
    }
  }
}
