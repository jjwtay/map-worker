/** The plugin: keeps GPX files in the worker, and draws them. */
import {
  type BoundingBox,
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
import {
  CLICK_TOLERANCE,
  drawShapes,
  farthest,
  fromDegrees,
  mapLayer,
  MapSystems,
  NamedLayers,
  pixelBox,
  projectionOf,
  resolutionOf,
  SeenArea,
  SeenDots,
  shapesAt,
  WEB_MERCATOR,
} from "@map-worker/toolkit/drawing";
import { AtOnce, Redraws, Web } from "@map-worker/toolkit/loading";
import { foundFeatures, readableFeatures } from "@map-worker/toolkit/store";

import type { GpxContract } from "../types.js";
import { Layer } from "./layer.js";
import type { LoadedFile, Shared } from "./loaded-file.js";
import { Turns } from "./turns.js";

type Answer = RequestAnswer<GpxContract, RequestType<GpxContract>>;
type Found = GpxContract["info"]["application/geo+json"];

/** How many files are read at the same time, so that a slow server does not hold up the others. */
const FILES_AT_ONCE = 4;
/** GPS varies by some meters when nothing moves. */
const MIN_ELEVATION_CHANGE = 3;
const MAX_BYTES = 250_000_000;
/** Many files can take a while, and each redraw of all of them takes longer. In milliseconds. */
const LONGEST_PAUSE = 4000;
/** How often the page hears how far a file is, in milliseconds. */
const PROGRESS = 200;

/** The plugin: loads GPX files in the worker, draws them, and says what is at a pixel. */
export class GpxPlugin implements LayerPlugin<GpxContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<GpxContract>;
  readonly #options: GpxContract["options"];
  readonly #layers = new NamedLayers<Layer>();
  readonly #redraws = new Map<Layer, Redraws>();
  readonly #queue = new AtOnce(FILES_AT_ONCE);
  #systems = new MapSystems();
  #shared: Shared;
  /** The most meters that a pixel had in any image, which are the units of web mercator. */
  #coarsest = 0;

  constructor(host: PluginHost<GpxContract>, options: GpxContract["options"]) {
    this.#host = host;
    this.#options = options;
    const { minElevationChange = MIN_ELEVATION_CHANGE, maxBytes = MAX_BYTES } = options;
    this.#shared = { web: new Web(), turns: new Turns(), minElevationChange, maxBytes };
    for (const source of options.layers) {
      const layer = new Layer(source);
      this.#layers.add(layer);
      const redraws = new Redraws((area) => this.#invalidate(layer, area), {
        longestPauseMs: LONGEST_PAUSE,
      });
      this.#redraws.set(layer, redraws);
    }
  }

  /** Begins to load the files of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { layers, proxy, fetcher, projections } = this.#options;
    const [web, systems] = await Promise.all([
      Web.open({ proxy, fetcher }),
      MapSystems.open(projections),
    ]);
    this.#shared = { ...this.#shared, web };
    this.#systems = systems;
    await Promise.all(Array.from(this.#layers, async (layer) => layer.check()));
    for (const { name, files = [] } of layers) {
      this.#load(this.#layers.get(name), files);
    }
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    const { names: crs } = this.#systems;
    return Array.from(this.#layers, ({ name, title }) => mapLayer({ name, title, crs }));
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
    const view = this.#systems.viewOf(request);
    this.#coarsest = Math.max(this.#coarsest, resolutionOf(view) * view.projection.meters);
    const layer = this.#layers.get(request.layer);
    const style = layer.styleAt(view);
    const area = new SeenArea(view, view.bbox, farthest(style.looks));
    const { shapes, looks } = await layer.drawing(style, area, signal, new SeenDots());
    return drawShapes(shapes, looks, view, signal);
  }

  /** Says what the styles of a layer mean, with the titles of its rules. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    return this.#layers.get(request.layer).legend(request, signal);
  }

  /** Gives the tracks, routes and waypoints at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { i, j, featureCount: count } = request;
    const layer = this.#layers.get(request.layer);
    const view = this.#systems.viewOf(request);
    const style = layer.styleAt(view);
    const area = new SeenArea(view, pixelBox(view), farthest(style.looks) + CLICK_TOLERANCE);
    const { shapes, looks } = await layer.drawing(style, area, signal);
    const ids = shapesAt(shapes, looks, view, { i, j, count });
    return foundFeatures(layer.store, { layer: layer.name, ids, geometry: false }, signal);
  }

  /** The tracks, routes and waypoints, for WFS. They can only be read. */
  readonly features: FeatureSource = readableFeatures((layer) => this.#layers.get(layer).store);

  /** Answers the page. */
  onRequest(
    message: RequestMessage<GpxContract, RequestType<GpxContract>>,
  ): Answer | Promise<Answer> {
    const layer = this.#layers.get(message.layer);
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
        if (file.box !== undefined) {
          redraws?.add(file.box);
        }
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

  #invalidate({ name, reach }: Layer, box: BoundingBox | undefined): void {
    if (box === undefined) {
      this.#host.invalidate({ layer: name });
      return;
    }
    // A line or a point reaches into the images beside it, the furthest in the coarsest one.
    const bbox = fromDegrees(projectionOf({ crs: WEB_MERCATOR }), box, reach * this.#coarsest);
    this.#host.invalidate({ layer: name, crs: WEB_MERCATOR, bbox });
  }

  #sendStatus({ name }: Layer, { id, status }: LoadedFile): void {
    this.#host.send({ type: "status", layer: name, file: id, status });
  }
}
