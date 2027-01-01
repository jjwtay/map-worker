/** The layers of a plugin whose data is loaded again and again. */
import type {
  InfoRequest,
  LabelRequest,
  MapLayer,
  PlacedLabel,
  RenderRequest,
} from "@map-worker/core/plugin";

import type { FoundFeatures } from "../click-types.js";
import type { LiveLayer } from "../live-layer-types.js";
import { foundFeatures } from "./found-features.js";
import { mapLayer } from "./map-layer.js";
import { MapSystems } from "./map-systems.js";
import { NamedLayers } from "./named-layers.js";
import { drawWorlds, idsInWorlds, labelsInWorlds } from "./worlds.js";

/**
 * Does what a plugin does with layers that keep themselves up to date. What they load, and how, is up
 * to each of them.
 *
 * @example
 * ```ts
 * async init() {
 *   this.#layers = new LiveLayers(this.#options.layers.map((source) => new QuakeLayer(source)));
 *   this.#layers.start();
 * }
 * layers = () => this.#layers.list();
 * dispose = () => this.#layers.stop();
 * render = async (request, signal) => this.#layers.render(request, signal);
 * labels = async (request) => this.#layers.labels(request);
 * ```
 */
export class LiveLayers<L extends LiveLayer> {
  readonly #layers: NamedLayers<L>;
  readonly #systems: MapSystems;

  /**
   * @param layers - The layers, in their order.
   * @param systems - What they can be drawn in. Without it, that is what is built in.
   * @throws MapWorkerError with the code `DuplicateLayer` when two have the same name.
   */
  constructor(layers: Iterable<L> = [], systems: MapSystems = new MapSystems()) {
    this.#layers = new NamedLayers(layers);
    this.#systems = systems;
  }

  /** Begins to load all of them, and does not wait for it. */
  start(): void {
    for (const layer of this.#layers) {
      layer.start();
    }
  }

  /** Stops loading. */
  stop(): void {
    for (const layer of this.#layers) {
      layer.stop();
    }
  }

  /** What `layers()` of the plugin gives. */
  list(): readonly MapLayer[] {
    const { names: crs } = this.#systems;
    return Array.from(this.#layers, ({ name, title }) => mapLayer({ name, title, crs }));
  }

  /** @throws MapWorkerError with the code `LayerNotDefined` when there is no layer with this name. */
  get(name: string): L {
    return this.#layers.get(name);
  }

  /** Loads one of them now, or all. */
  async refresh(name?: string): Promise<void> {
    const layers = name === undefined ? [...this.#layers] : [this.get(name)];
    await Promise.all(layers.map(async (layer) => layer.refresh()));
  }

  /** Draws the layer of a request. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<OffscreenCanvas> {
    const layer = this.get(request.layer);
    return drawWorlds(this.#systems.viewOf(request), async (view) => layer.render(view, signal));
  }

  /** Gives the texts of the layer of a request as data. A layer that has none gives none. */
  async labels(request: LabelRequest): Promise<readonly PlacedLabel[]> {
    const layer = this.get(request.layer);
    return labelsInWorlds(this.#systems.viewOf(request), (view) => layer.labels?.(view) ?? []);
  }

  /** Gives what is at a pixel, the topmost first, or nothing. */
  async featureInfo(request: InfoRequest, signal: AbortSignal): Promise<FoundFeatures | undefined> {
    const { layer: name, i, j, featureCount: count } = request;
    const layer = this.get(name);
    const ids = await idsInWorlds(this.#systems.viewOf(request), count, async (view, most) =>
      layer.idsAt(view, { i, j, count: most }, signal),
    );
    return foundFeatures(layer.store, { layer: name, ids }, signal);
  }
}
