/** The plugin: keeps GPX files in the worker, and draws them. */
import {
  type BoundingBox,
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
  fromDegrees,
  projectionOf,
  resolutionOf,
  SeenArea,
  SeenDots,
  shapesAt,
  WEB_MERCATOR,
} from "@map-worker/features/drawing";

import type { GpxContract } from "../types.js";
import { AtOnce } from "./at-once.js";
import { Layer } from "./layer.js";
import type { LoadedFile, Shared } from "./loaded-file.js";
import { Redraws } from "./redraws.js";
import { Turns } from "./turns.js";
import { importFetcher, Web } from "./web.js";

type Answer = RequestAnswer<GpxContract, RequestType<GpxContract>>;
type Found = GpxContract["info"]["application/geo+json"];

/** How many files are read at the same time, so that a slow server does not hold up the others. */
const FILES_AT_ONCE = 4;
/** GPS varies by some meters when nothing moves. */
const MIN_ELEVATION_CHANGE = 3;
const MAX_BYTES = 250_000_000;
/** How often the page hears how far a file is, in milliseconds. */
const PROGRESS = 200;

/** The plugin: loads GPX files in the worker, draws them, and says what is at a pixel. */
export class GpxPlugin implements LayerPlugin<GpxContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<GpxContract>;
  readonly #options: GpxContract["options"];
  readonly #layers = new Map<string, Layer>();
  readonly #redraws = new Map<Layer, Redraws>();
  readonly #queue = new AtOnce(FILES_AT_ONCE);
  #shared: Shared;
  /** The most meters that a pixel had in any image, which are the units of web mercator. */
  #coarsest = 0;

  constructor(host: PluginHost<GpxContract>, options: GpxContract["options"]) {
    this.#host = host;
    this.#options = options;
    const { minElevationChange = MIN_ELEVATION_CHANGE, maxBytes = MAX_BYTES } = options;
    this.#shared = { web: new Web(), turns: new Turns(), minElevationChange, maxBytes };
    for (const source of options.layers) {
      const { name } = source;
      if (this.#layers.has(name)) {
        throw new MapWorkerError("DuplicateLayer", `There are two layers "${name}"`, name);
      }
      const layer = new Layer(source);
      this.#layers.set(name, layer);
      this.#redraws.set(layer, new Redraws((area) => this.#invalidate(layer, area)));
    }
  }

  /** Begins to load the files of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher: url } = this.#options;
    const fetcher = url === undefined ? undefined : await importFetcher(url);
    this.#shared = { ...this.#shared, web: new Web({ proxy, fetcher }) };
    await Promise.all(Array.from(this.#layers.values(), async (layer) => layer.check()));
    for (const { name, files = [] } of layers) {
      this.#load(this.#layerOf(name), files);
    }
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    return Array.from(this.#layers.values(), ({ name, title }) => ({
      name,
      title,
      crs: DRAWABLE_CRSS,
      queryable: true,
    }));
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const [layer, redraws] of this.#redraws) {
      layer.stop();
      redraws.stop();
    }
  }

  /** Draws a layer, as far as it is loaded. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const resolution = resolutionOf(request) * projectionOf(request.crs).meters;
    this.#coarsest = Math.max(this.#coarsest, resolution);
    const layer = this.#layerOf(request.layer);
    const style = layer.styleAt(request);
    const area = new SeenArea(request, request.bbox, farthest(style.looks));
    const { shapes, looks } = await layer.drawing(style, area, signal, new SeenDots());
    return drawShapes(shapes, looks, request, signal);
  }

  /** Says what the styles of a layer mean, with the titles of its rules. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    return this.#layerOf(request.layer).legend(request, signal);
  }

  /** Gives the tracks, routes and waypoints at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { bbox, width, height, i, j, featureCount: count } = request;
    const layer = this.#layerOf(request.layer);
    const style = layer.styleAt(request);
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const pixel = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const area = new SeenArea(request, pixel, farthest(style.looks) + CLICK_TOLERANCE);
    const { shapes, looks } = await layer.drawing(style, area, signal);
    const ids = shapesAt(shapes, looks, request, { i, j, count });
    if (ids.length === 0) {
      return undefined;
    }
    const { features } = await layer.store.query(
      { layer: layer.name, ids, limit: ids.length, geometry: false },
      signal,
    );
    return {
      type: "FeatureCollection",
      features: features
        .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
        .map((feature) => ({ type: "Feature", ...feature })),
    };
  }

  /** The tracks, routes and waypoints, for WFS. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layerOf(layer).store.describe(layer),
    query: async (query, signal) => this.#layerOf(query.layer).store.query(query, signal),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).store.count(selection, signal),
  };

  /** Answers the page. */
  onRequest(
    message: RequestMessage<GpxContract, RequestType<GpxContract>>,
  ): Answer | Promise<Answer> {
    const layer = this.#layerOf(message.layer);
    switch (message.type) {
      case "load":
        return this.#load(layer, message.files);
      case "remove":
        return this.#remove(layer, message.file);
      case "status":
        return layer.files;
      case "profile":
        return layer.profile(message.id, message.most);
    }
  }

  #load(layer: Layer, sources: Parameters<Layer["addFiles"]>[0]): void {
    for (const file of layer.addFiles(sources)) {
      this.#queue.add(async () => this.#read(layer, file));
    }
  }

  /** Reads a file, and says how far it is. */
  async #read(layer: Layer, file: LoadedFile): Promise<void> {
    if (file.isStopped) {
      return;
    }
    const redraws = this.#redraws.get(layer);
    let last = performance.now();
    await file.load(this.#shared, async (features) => {
      if (features.length > 0) {
        await layer.addFeatures(file, features);
        redraws?.add(file.box);
      }
      if (performance.now() - last > PROGRESS) {
        last = performance.now();
        this.#sendStatus(layer, file);
      }
    });
    if (file.isStopped) {
      return;
    }
    this.#sendStatus(layer, file);
    if (!layer.isLoading) {
      redraws?.now();
    }
  }

  async #remove(layer: Layer, id: string): Promise<void> {
    const box = await layer.remove(id);
    if (box !== undefined) {
      this.#invalidate(layer, box);
    }
  }

  #layerOf(name: string): Layer {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }

  #invalidate({ name, reach }: Layer, box: BoundingBox): void {
    // A line or a point reaches into the images beside it, the furthest in the coarsest one.
    const bbox = fromDegrees(projectionOf(WEB_MERCATOR), box, reach * this.#coarsest);
    this.#host.invalidate({ layer: name, crs: WEB_MERCATOR, bbox });
  }

  #sendStatus({ name }: Layer, { id, status }: LoadedFile): void {
    this.#host.send({ type: "status", layer: name, file: id, status });
  }
}
