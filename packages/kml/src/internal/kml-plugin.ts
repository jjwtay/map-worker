/** The plugin: keeps KML files in the worker, draws them, and tells the page what it shows of them. */
import {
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
import { mapLayer } from "@map-worker/toolkit/drawing";
import { Web } from "@map-worker/toolkit/loading";
import { foundFeatures, readableFeatures } from "@map-worker/toolkit/store";

import type { KmlContract, KmlFile, KmlNodeRef } from "../types.js";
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
  readonly #files = new Map<string, FileOnMap>();
  readonly #drawing = new FileDrawing();
  #web = new Web();

  constructor(host: PluginHost<KmlContract>, options: KmlContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the files of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { files = [], proxy, fetcher } = this.#options ?? {};
    this.#web = await Web.open({ proxy, fetcher });
    for (const file of files.map((source) => this.#add(source))) {
      file.read();
    }
  }

  /** A layer for each file, in the order in which they were added. */
  layers(): readonly MapLayer[] {
    return [...this.#files.values()].map(({ file: { name, tree } }) =>
      mapLayer({ name, title: tree.root.name }),
    );
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const file of this.#files.values()) {
      file.stop();
    }
  }

  /** Draws a file: its overlays, then its shapes, and the icons on top. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const shown = this.#fileOf(request.layer);
    const end = shown.drawing(request);
    try {
      return await this.#drawing.draw(shown, request, signal);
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
    const shown = this.#fileOf(layer);
    const ids = await this.#drawing.idsAt(shown, request, signal);
    return foundFeatures(shown.file.store, { layer, ids, geometry: false }, signal);
  }

  /** The placemarks, for WFS. They can only be read. */
  readonly features: FeatureSource = readableFeatures((layer) => this.#fileOf(layer).file.store);

  /** Answers the page. */
  onRequest(
    message: RequestMessage<KmlContract, RequestType<KmlContract>>,
  ): RequestAnswer<KmlContract, RequestType<KmlContract>> {
    switch (message.type) {
      case "load":
        return this.#load(message.file);
      case "remove":
        return this.#remove(message.file);
      case "status":
        return this.#fileOf(message.file).status;
      case "nodes": {
        const { file } = this.#fileOf(message.file);
        return file.nodes(message.node, message.offset ?? 0, message.limit);
      }
      case "show":
        return this.#show(message, message.shown);
      case "place": {
        const { file } = this.#fileOf(message.file);
        return file.place(file.node(message.node));
      }
      case "proxy":
        return this.#setProxy(message.proxy);
    }
  }

  #add(source: KmlFile): FileOnMap {
    const { name, data } = source;
    if (this.#files.has(name)) {
      throw new MapWorkerError("DuplicateLayer", `There is a file "${name}" already`, name);
    }
    if (typeof data === "string" && !URL.canParse(data)) {
      throw new TypeError(`"${data}" is not a complete address, which the worker needs`);
    }
    const { images } = this.#drawing;
    const file = new LoadedFile(source, this.#web, images, this.#options?.networkLinks);
    const shown = new FileOnMap(file, this.#host);
    this.#files.set(name, shown);
    return shown;
  }

  #load(source: KmlFile): void {
    const file = this.#add(source);
    try {
      this.#host.layersChanged();
    } catch (error) {
      // Another plugin has a layer with this name.
      this.#files.delete(source.name);
      throw error;
    }
    file.read();
  }

  #remove(name: string): void {
    this.#fileOf(name).stop();
    this.#files.delete(name);
    this.#host.layersChanged();
  }

  #show({ file: name, node }: KmlNodeRef, shown: boolean): void {
    const onMap = this.#fileOf(name);
    const { file } = onMap;
    const box = file.boxOf(file.show(file.node(node), shown));
    if (box !== undefined) {
      onMap.redraw(box);
    }
  }

  #setProxy(proxy: string | undefined): void {
    this.#web.setProxy(proxy);
    for (const shown of this.#files.values()) {
      shown.file.retryLinks();
      if (shown.file.images.retry()) {
        shown.redraw();
        shown.sendImages();
      }
    }
  }

  #fileOf(layer: string): FileOnMap {
    const file = this.#files.get(layer);
    if (file === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no file "${layer}"`, layer);
    }
    return file;
  }
}
