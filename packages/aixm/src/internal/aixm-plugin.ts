/** The plugin: keeps aeronautical data in the worker, and draws it. */
import { chartRoles } from "@aixm-ts/symbols";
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
  yieldToMessages,
} from "@map-worker/core/plugin";
import { DRAWABLE_CRSS } from "@map-worker/features/drawing";
import { Alarm } from "@map-worker/features/live";

import type { AixmContract, AixmFile } from "../types.js";
import { affectedBy } from "./affected.js";
import { Archive } from "./archive.js";
import { AtOnce } from "./at-once.js";
import { boxOf, union } from "./boxes.js";
import { itemsOf } from "./items.js";
import { Layer } from "./layer.js";
import { type Contents, LoadedFile } from "./loaded-file.js";
import { importFetcher, Web } from "./web.js";

type Answer = RequestAnswer<AixmContract, RequestType<AixmContract>>;
type Found = AixmContract["info"]["application/geo+json"];

/** How many files are read at the same time, so that a slow server does not hold up the others. */
const FILES_AT_ONCE = 4;
/** The airports of the FAA are 722 MB. */
const MAX_BYTES = 1_000_000_000;
/** How often the page hears how far a file is, in milliseconds. */
const PROGRESS = 200;
/** The time between two changes of the map while files are loading. It doubles up to the longest one. */
const FIRST_PAUSE = 250;
const LONGEST_PAUSE = 4000;

function checked(date: Date | undefined): Date | undefined {
  if (date !== undefined && Number.isNaN(date.getTime())) {
    throw new RangeError("The date is not valid");
  }
  return date;
}

/** The plugin: loads AIXM in the worker, draws it, and says what is at a pixel. */
export class AixmPlugin implements LayerPlugin<AixmContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<AixmContract>;
  readonly #options: AixmContract["options"];
  readonly #layers = new Map<string, Layer>();
  readonly #files = new Map<string, LoadedFile>();
  readonly #archive = new Archive(itemsOf, new Date());
  readonly #queue = new AtOnce(FILES_AT_ONCE);
  readonly #disposed = new AbortController();
  readonly #nextChange = new Alarm();
  /** The moment that is shown. Without one, it is now, also later. */
  #date: Date | undefined;
  #web = new Web();
  /** The update that has not begun, which all share that ask for one. */
  #next: Promise<void> | undefined;
  /** Is done when no update is running. It never rejects. */
  #running: Promise<void> = Promise.resolve();
  #updatedAt = Number.NEGATIVE_INFINITY;
  #pause = FIRST_PAUSE;

  constructor(host: PluginHost<AixmContract>, options: AixmContract["options"]) {
    this.#host = host;
    this.#options = options;
    this.#date = checked(options.date);
    for (const source of options.layers) {
      const { name } = source;
      if (this.#layers.has(name)) {
        throw new MapWorkerError("DuplicateLayer", `There are two layers "${name}"`, name);
      }
      this.#layers.set(name, new Layer(source));
    }
  }

  /** Begins to load the files of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { files = [], proxy, fetcher: url } = this.#options;
    const fetcher = url === undefined ? undefined : await importFetcher(url);
    this.#web = new Web({ proxy, fetcher });
    this.#load(files);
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
    this.#disposed.abort();
    this.#nextChange.clear();
    for (const file of this.#files.values()) {
      file.stop();
    }
  }

  /** Draws a layer, as far as it is loaded. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    return this.#layerOf(request.layer).render(request, signal);
  }

  /** Says what the symbols and lines of a layer mean. */
  legend(request: LegendRequest): readonly LegendEntry[] {
    return this.#layerOf(request.layer).legend(request);
  }

  /** Gives the features at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { i, j, featureCount: count } = request;
    const layer = this.#layerOf(request.layer);
    const ids = await layer.idsAt(request, { i, j, count }, signal);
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

  /** The features, for WFS. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#layerOf(layer).store.describe(layer),
    query: async (query, signal) => this.#layerOf(query.layer).store.query(query, signal),
    count: async (selection, signal) =>
      this.#layerOf(selection.layer).store.count(selection, signal),
  };

  /** Answers the page. */
  onRequest(
    message: RequestMessage<AixmContract, RequestType<AixmContract>>,
  ): Answer | Promise<Answer> {
    switch (message.type) {
      case "load":
        return this.#load(message.files);
      case "remove":
        return this.#remove(message.file);
      case "show":
        return this.#show(message.file, message.shown);
      case "date":
        return this.#goTo(message.date);
      case "status":
        return Array.from(this.#files.values(), ({ status }) => status);
    }
  }

  /** Adds all of the files, or none and throws. */
  #load(sources: readonly AixmFile[]): void {
    const names = new Set(this.#files.keys());
    for (const { id, data } of sources) {
      if (names.has(id)) {
        throw new TypeError(`There is a file "${id}" already`);
      }
      if (typeof data === "string" && !URL.canParse(data)) {
        throw new TypeError(`"${data}" is not a complete address, which the worker needs`);
      }
      names.add(id);
    }
    for (const source of sources) {
      const file = new LoadedFile(source);
      this.#files.set(file.id, file);
      this.#queue.add(async () => this.#read(file));
    }
  }

  /** Reads a file, and says how far it is. */
  async #read(file: LoadedFile): Promise<void> {
    let toldAt = performance.now();
    await file.load({
      web: this.#web,
      maxBytes: this.#options.maxBytes ?? MAX_BYTES,
      onPiece: async ({ piece, document }) => {
        this.#archive.add(piece, document);
        const now = performance.now();
        if (now - toldAt > PROGRESS) {
          toldAt = now;
          this.#tell(file);
        }
        if (now - this.#updatedAt > this.#pause) {
          this.#pause = Math.min(this.#pause * 2, LONGEST_PAUSE);
          await this.#update();
        }
        await yieldToMessages();
      },
      onEnd: async () => {
        await this.#update();
        return this.#contentsOf(file);
      },
    });
    this.#pause = FIRST_PAUSE;
    if (!file.isStopped) {
      this.#tell(file);
    }
  }

  async #remove(id: string): Promise<void> {
    const file = this.#fileOf(id);
    file.stop();
    this.#files.delete(id);
    this.#archive.remove(file);
    await this.#update();
  }

  async #show(id: string, isShown: boolean): Promise<void> {
    const file = this.#fileOf(id);
    file.isShown = isShown;
    this.#archive.show(file, isShown);
    await this.#update();
  }

  async #goTo(date: Date | undefined): Promise<void> {
    this.#date = checked(date);
    await this.#update();
  }

  /** Brings the layers up to date with the archive. One update is enough for all that wait for it. */
  async #update(): Promise<void> {
    this.#next ??= this.#running.then(async () => {
      this.#next = undefined;
      this.#archive.at(this.#date ?? new Date());
      await this.#archive.settle(this.#disposed.signal);
      const items = [...this.#archive.items()];
      const roles = chartRoles(items.flatMap(({ links }) => (links === undefined ? [] : [links])));
      const affected = affectedBy(items);
      for (const layer of this.#layers.values()) {
        if (await layer.update(items, roles, affected, this.#disposed.signal)) {
          this.#host.invalidate({ layer: layer.name });
        }
      }
      this.#updatedAt = performance.now();
      this.#wakeUp();
    });
    const update = this.#next;
    this.#running = update.catch(() => {});
    return update;
  }

  /** Changes the map by itself when something begins or ends, unless a moment was chosen. */
  #wakeUp(): void {
    const { nextChange } = this.#archive;
    if (this.#date !== undefined || nextChange === undefined || this.#disposed.signal.aborted) {
      this.#nextChange.clear();
      return;
    }
    this.#nextChange.set(nextChange, () => {
      // It only fails when the plugin is disposed.
      this.#update().catch(() => {});
    });
  }

  #contentsOf(file: LoadedFile): Contents {
    let [problems, bbox]: [number, BoundingBox | undefined] = [0, undefined];
    for (const converted of this.#archive.featuresOf(file)) {
      problems += converted.problems;
      for (const { geometry } of converted.items) {
        bbox = union(bbox, geometry === null ? undefined : boxOf(geometry));
      }
    }
    return { features: this.#archive.countOf(file), problems, bbox };
  }

  #fileOf(id: string): LoadedFile {
    const file = this.#files.get(id);
    if (file === undefined) {
      throw new TypeError(`There is no file "${id}"`);
    }
    return file;
  }

  #layerOf(name: string): Layer {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }

  #tell(file: LoadedFile): void {
    this.#host.send({ type: "status", ...file.status });
  }
}
