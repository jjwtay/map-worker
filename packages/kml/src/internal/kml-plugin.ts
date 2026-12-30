/** The plugin: keeps KML files in the worker, draws them, and tells the page what it shows of them. */
import {
  type FeatureSource,
  type InfoRequest,
  type LayerPlugin,
  type MapLayer,
  type PluginHost,
  type PluginImage,
  type RenderRequest,
  type RequestAnswer,
  type RequestMessage,
  type RequestType,
} from "@map-worker/core/plugin";
import {
  drawWorlds,
  idsInWorlds,
  mapLayer,
  MapSystems,
  NamedLayers,
} from "@map-worker/toolkit/drawing";
import { checkAddress, Web } from "@map-worker/toolkit/loading";
import { foundFeatures, readableFeatures } from "@map-worker/toolkit/store";

import type { KmlContract, KmlLayer, KmlNodeRef } from "../types.js";
import { FileDrawing } from "./file-drawing.js";
import { FileOnMap } from "./file-on-map.js";
import { LoadedFile } from "./loaded-file.js";

type Found = KmlContract["info"]["application/geo+json"];

/** The plugin: keeps KML files in the worker, draws them, and says what is in them. */
export class KmlPlugin implements LayerPlugin<KmlContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<KmlContract>;
  readonly #options: KmlContract["options"];
  readonly #layers = new NamedLayers<FileOnMap>();
  readonly #drawing = new FileDrawing();
  #web = new Web();
  #systems = new MapSystems();

  constructor(host: PluginHost<KmlContract>, options: KmlContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the layers of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { layers = [], proxy, fetcher, projections } = this.#options ?? {};
    [this.#web, this.#systems] = await Promise.all([
      Web.open({ proxy, fetcher }),
      MapSystems.open(projections),
    ]);
    this.#add(layers);
  }

  /** The layers, in the order in which they were added. */
  layers(): readonly MapLayer[] {
    const { names: crs } = this.#systems;
    return Array.from(this.#layers, ({ file: { name, tree } }) =>
      mapLayer({ name, title: tree.root.name, crs }),
    );
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const layer of this.#layers) {
      layer.stop();
    }
  }

  /** Draws a layer: its overlays, then its shapes, and the icons on top. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const shown = this.#layers.get(request.layer);
    const view = this.#systems.viewOf(request);
    const end = shown.drawing(view);
    try {
      return await drawWorlds(view, async (world) => this.#drawing.draw(shown, world, signal));
    } finally {
      end();
    }
  }

  /** Gives the placemarks at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer } = request;
    const shown = this.#layers.get(layer);
    const view = this.#systems.viewOf(request);
    const ids = await idsInWorlds(view, request.featureCount, async (world) =>
      this.#drawing.idsAt(shown, world, signal),
    );
    return foundFeatures(shown.file.store, { layer, ids, geometry: false }, signal);
  }

  /** The placemarks, for WFS. They can only be read. */
  readonly features: FeatureSource = readableFeatures(
    (layer) => this.#layers.get(layer).file.store,
  );

  /** Answers the page. */
  onRequest(
    message: RequestMessage<KmlContract, RequestType<KmlContract>>,
  ): RequestAnswer<KmlContract, RequestType<KmlContract>> {
    switch (message.type) {
      case "load":
        return this.#add(message.layers, () => this.#host.layersChanged());
      case "remove":
        return this.#remove(message.layer);
      case "status":
        return this.#layers.get(message.layer).status;
      case "nodes": {
        const { file } = this.#layers.get(message.layer);
        return file.nodes(message.node, message.offset ?? 0, message.limit);
      }
      case "show":
        return this.#show(message, message.shown);
      case "place": {
        const { file } = this.#layers.get(message.layer);
        return file.place(file.node(message.node));
      }
      case "proxy":
        return this.#setProxy(message.proxy);
    }
  }

  /** Adds all of the layers and begins to read them, or none and throws. */
  #add(sources: readonly KmlLayer[], changed?: () => void): void {
    const layers = sources.map((source) => {
      checkAddress(source.data);
      const { networkLinks: followsLinks, maxBytes } = this.#options ?? {};
      const { images } = this.#drawing;
      const how = { web: this.#web, images, followsLinks, maxBytes };
      return new FileOnMap(new LoadedFile(source, how), this.#host);
    });
    this.#layers.addAll(layers, changed);
    for (const layer of layers) {
      layer.read();
    }
  }

  #remove(name: string): void {
    this.#layers.remove(name).stop();
    this.#host.layersChanged();
  }

  #show({ layer, node }: KmlNodeRef, shown: boolean): void {
    const onMap = this.#layers.get(layer);
    const { file } = onMap;
    const box = file.boxOf(file.show(file.node(node), shown));
    if (box !== undefined) {
      onMap.redraw(box);
    }
  }

  #setProxy(proxy: string | undefined): void {
    this.#web.setProxy(proxy);
    for (const shown of this.#layers) {
      shown.file.retryLinks();
      if (shown.file.images.retry()) {
        shown.redraw();
        shown.sendImages();
      }
    }
  }
}
