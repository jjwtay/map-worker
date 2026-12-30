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
  type RequestMessage,
} from "@map-worker/core/plugin";
import {
  checkRules,
  CLICK_TOLERANCE,
  drawShapes,
  farthest,
  fromDegrees,
  LayerStyles,
  mapLayer,
  MapSystems,
  pixelBox,
  type ProjectedRequest,
  projectionOf,
  resolutionOf,
  type ScaleStyle,
  shapesAt,
  toDegrees,
  WEB_MERCATOR,
} from "@map-worker/toolkit/drawing";
import {
  type FeatureStore,
  foundFeatures,
  MemoryStore,
  SavedStore,
  type SavedStoreLayer,
  type Shape,
} from "@map-worker/toolkit/store";

import type { FeatureLayer, FeaturesContract } from "../types.js";
import { Legends } from "./legends.js";
import { readLayer } from "./read-data.js";

type Found = FeaturesContract["info"]["application/geo+json"];

/** The layer for a store that saves, which only loads its data when nothing was saved. */
function savedLayer(layer: FeatureLayer): SavedStoreLayer {
  const { name, fields } = layer;
  const load = async () => readLayer(layer);
  return { name, ...(fields !== undefined && { fields }), load };
}

/** The plugin: draws the layers of a store, and lets protocols query and edit them. */
export class FeaturesPlugin implements LayerPlugin<FeaturesContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<FeaturesContract>;
  readonly #options: FeaturesContract["options"];
  readonly #styles: Map<string, LayerStyles>;
  /** The latest request for other styles. The next one waits for it, so that the last one counts. */
  #restyling: Promise<void> = Promise.resolve();
  #store: FeatureStore = new MemoryStore([]);
  #systems = new MapSystems();
  #legends = new Legends(this.#store);
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

  constructor(host: PluginHost<FeaturesContract>, options: FeaturesContract["options"]) {
    this.#host = host;
    this.#options = options;
    this.#styles = new Map(options.layers.map((layer) => [layer.name, new LayerStyles(layer)]));
  }

  /** Loads the data of all layers, or what was saved of them. */
  async init(): Promise<void> {
    const { layers, persist, projections } = this.#options;
    this.#systems = await MapSystems.open(projections);
    this.#store =
      persist === undefined
        ? new MemoryStore(await Promise.all(layers.map(readLayer)))
        : await SavedStore.open(persist, layers.map(savedLayer));
    this.#legends = new Legends(this.#store);
    try {
      await Promise.all(layers.map(async (layer) => this.#checkRules(layer)));
    } catch (error) {
      // Others can have what is saved.
      await this.#store.close?.();
      throw error;
    }
  }

  /** Lets others have what is saved. */
  dispose(): void {
    this.#store.close?.().catch(() => {});
  }

  /** Answers the page. */
  async onRequest(message: RequestMessage<FeaturesContract, "styles">): Promise<void> {
    const before = this.#restyling;
    const done = (async () => {
      await before;
      await this.#restyle(message);
    })();
    this.#restyling = done.catch(() => {});
    return done;
  }

  /** The layers, in the order of the options. */
  layers(): readonly MapLayer[] {
    const { names: crs } = this.#systems;
    return this.#options.layers.map(({ name, title = name }) =>
      mapLayer({ name, title, crs, styles: this.#stylesOf(name).names }),
    );
  }

  /** Draws the features of a layer. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const view = this.#systems.viewOf(request);
    const style = this.#styleFor(view);
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    const shapes = await this.#shapes(view, view.bbox, 0, style, signal);
    return drawShapes(shapes, style.looks, view, signal);
  }

  /** Gives the features at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, i, j, featureCount: count } = request;
    const view = this.#systems.viewOf(request);
    const style = this.#styleFor(view);
    const near = await this.#shapes(view, pixelBox(view), CLICK_TOLERANCE, style, signal);
    const ids = shapesAt(near, style.looks, view, { i, j, count });
    return foundFeatures(this.#store, { layer, ids }, signal);
  }

  /** Says what the styles of a layer mean, with the titles of its rules. */
  async legend(request: LegendRequest, signal: AbortSignal): Promise<readonly LegendEntry[]> {
    const { layer, style, scaleDenominator } = request;
    const looks = this.#stylesOf(layer).of(style).legend(scaleDenominator);
    return this.#legends.entries(looks, request, signal);
  }

  /** The features of the layers, for protocols. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#store.describe(layer),
    query: async (query, signal) => this.#store.query(query, signal),
    count: async (selection, signal) => this.#store.count(selection, signal),
    edit: async (edits) => {
      const { ids, changed } = await this.#store.edit(edits);
      const projection = projectionOf({ crs: WEB_MERCATOR });
      for (const { layer, bbox } of changed) {
        this.#legends.forget(layer);
        // A line or a point reaches into the images beside it, the furthest in the coarsest one.
        const margin = this.#stylesOf(layer).reach * this.#coarsest;
        this.#host.invalidate({
          layer,
          crs: WEB_MERCATOR,
          bbox: fromDegrees(projection, bbox, margin),
        });
      }
      return { ids };
    },
  };

  /** The shapes that can be seen in a box of a map, or that are up to `more` pixels from it. */
  async #shapes(
    request: ProjectedRequest,
    bbox: RenderRequest["bbox"],
    more: number,
    { filters, looks }: ScaleStyle,
    signal: AbortSignal,
  ): Promise<readonly Shape[]> {
    const { layer } = request;
    const margin = (farthest(looks) + more) * resolutionOf(request);
    const box = toDegrees(projectionOf(request), bbox, margin);
    const [shapes = []] = await (filters === undefined
      ? this.#store.shapes(layer, [box], signal)
      : this.#store.shapes(layer, [box], signal, filters));
    return shapes;
  }

  async #restyle({
    layer: name,
    styles,
  }: RequestMessage<FeaturesContract, "styles">): Promise<void> {
    const source = this.#options.layers.find((layer) => layer.name === name);
    if (source === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    const layer = { ...source, styles };
    const made = new LayerStyles(layer);
    await this.#checkRules(layer);
    this.#styles.set(name, made);
    this.#legends.forget(name);
    this.#host.invalidate({ layer: name });
    this.#host.layersChanged();
  }

  async #checkRules(layer: FeatureLayer): Promise<void> {
    const { name } = layer;
    const description = this.#store.describe(name);
    if (description !== undefined) {
      const { signal } = new AbortController();
      // Without ids there is nothing to look at, so only the filter is tried.
      await checkRules(layer, description, async (filter) =>
        this.#store.count({ layer: name, ids: [], filter }, signal),
      );
    }
  }

  #stylesOf(layer: string): LayerStyles {
    return this.#styles.get(layer) ?? new LayerStyles({});
  }

  #styleFor(request: ProjectedRequest): ScaleStyle {
    const { layer, style } = request;
    const { meters } = projectionOf(request);
    return this.#stylesOf(layer)
      .of(style)
      .at(resolutionOf(request) * meters);
  }
}
