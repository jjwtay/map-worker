/** The plugin: keeps KML files in the worker, draws them, and tells the page what it shows of them. */
import {
  type BoundingBox,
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
import {
  CLICK_TOLERANCE,
  DRAWABLE_CRSS,
  drawShapes,
  fromDegrees,
  projectionOf,
  reachOf,
  resolutionOf,
  shapesAt,
  toDegrees,
  WEB_MERCATOR,
} from "@map-worker/features/drawing";
import type { Shape } from "@map-worker/features/store";

import type { KmlContract, KmlFile, KmlNodeRef, KmlStatus } from "../types.js";
import { Arrivals } from "./arrivals.js";
import { type Icon, reachOfIcon } from "./icon.js";
import { drawIcons, iconsAt, type Stamp, stampOf } from "./icon-drawing.js";
import { Images } from "./images.js";
import type { Overlay } from "./overlay.js";
import { canvasOf, drawOutline, drawOverlay, OUTLINE_REACH } from "./overlay-drawing.js";
import { LoadedFile } from "./loaded-file.js";
import { type View, viewOf } from "./region.js";
import { BOTH, importFetcher, Web } from "./web.js";

type Found = KmlContract["info"]["application/geo+json"];

/** How long to wait before the map shows more of a file that is loading. It doubles. */
const FIRST_LOOK = 400;
const LONGEST_WAIT = 10_000;
/** How often the page hears how far a file is. */
const PROGRESS = 200;

/** The points that have an icon now, and all else. A point whose icon is loading is in neither. */
function split(
  shapes: readonly Shape[],
  file: LoadedFile,
  stamps: ReadonlyMap<number, Stamp>,
): { readonly icons: readonly Shape[]; readonly others: readonly Shape[] } {
  const [icons, others]: [Shape[], Shape[]] = [[], []];
  for (const shape of shapes) {
    const { rule = -1 } = shape;
    const icon = file.icons.get(rule);
    if (icon === undefined || file.images.missing(icon.href)?.type === "failed") {
      others.push(shape);
    } else if (stamps.has(rule)) {
      icons.push(shape);
    }
  }
  return { icons, others };
}

/** The plugin: keeps KML files in the worker, draws them, and says what is in them. */
export class KmlPlugin implements LayerPlugin<KmlContract> {
  /** What this answers clicks with. */
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<KmlContract>;
  readonly #options: KmlContract["options"];
  readonly #files = new Map<string, LoadedFile>();
  /** What is new in each file since the map was drawn again. */
  readonly #arrivals = new Map<LoadedFile, Arrivals>();
  /** The files of which the map has shown something. */
  readonly #seen = new WeakSet<LoadedFile>();
  readonly #images = new Images();
  /** Each icon in its size and color, by the pixels that one of the page has. */
  readonly #allStamps = new WeakMap<Icon, Map<number, Stamp>>();
  #web = new Web();
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

  constructor(host: PluginHost<KmlContract>, options: KmlContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  /** Begins to load the files of the options. The plugin does not wait for them. */
  async init(): Promise<void> {
    const { files = [], proxy, fetcher } = this.#options ?? {};
    if (proxy !== undefined && fetcher !== undefined) {
      throw new TypeError(BOTH);
    }
    this.#web = new Web(proxy, fetcher === undefined ? undefined : await importFetcher(fetcher));
    for (const file of files.map((source) => this.#add(source))) {
      this.#read(file);
    }
  }

  /** A layer for each file, in the order in which they were added. */
  layers(): readonly MapLayer[] {
    return [...this.#files.values()].map(({ name, tree }) => ({
      name,
      title: tree.root.name,
      crs: DRAWABLE_CRSS,
      queryable: true,
    }));
  }

  /** Stops all that is still loading. */
  dispose(): void {
    for (const file of this.#files.values()) {
      this.#stop(file);
    }
  }

  /** Draws a file: its overlays, then its shapes, and the icons on top. */
  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const arrivals = this.#arrivalsOf(this.#fileOf(request.layer));
    // The map does not wait for an image that is drawn ahead.
    const end = request.isAhead === true ? undefined : arrivals.drawing();
    try {
      return await this.#draw(request, signal);
    } finally {
      end?.();
    }
  }

  async #draw(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    const file = this.#fileOf(request.layer);
    const view = viewOf(request);
    // The image does not wait for them. It is drawn again when they are there.
    file.loadIn(view, request.isAhead);
    const shapes = await this.#shapes(file, request, { bbox: request.bbox, view }, signal);
    const overlays = file.overlays(this.#degrees(request, request.bbox, OUTLINE_REACH), view);
    const stamps = await this.#stamps(file, shapes, request.pixelRatio);
    signal.throwIfAborted();
    // Icons are on top of all else, as in Google Earth.
    const { icons, others } = split(shapes, file, stamps);
    let image = await drawShapes(others, file.looks, request, signal);
    if (overlays.length > 0) {
      image = await this.#under(image, file, overlays, request, signal);
    }
    const context = icons.length === 0 ? null : image.getContext("2d");
    if (context !== null) {
      await drawIcons(context, request, icons, stamps, signal);
    }
    return image;
  }

  /** Gives the placemarks at a pixel. */
  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, bbox, width, height, i, j, featureCount: count } = request;
    const file = this.#fileOf(layer);
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const pixel = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const view = viewOf(request);
    // The image can be from before what it shows was let go of.
    file.loadIn(view);
    const where = { bbox: pixel, more: CLICK_TOLERANCE, view };
    const near = await this.#shapes(file, request, where, signal);
    const stamps = await this.#stamps(file, near, request.pixelRatio);
    const { icons, others } = split(near, file, stamps);
    const ids = [...iconsAt(icons, stamps, request, { i, j, count })];
    ids.push(...shapesAt(others, file.looks, request, { i, j, count: count - ids.length }));
    if (ids.length === 0) {
      return undefined;
    }
    const { features } = await file.store.query(
      { layer, ids, limit: ids.length, geometry: false },
      signal,
    );
    return {
      type: "FeatureCollection",
      features: features
        .toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
        .map((feature) => ({ type: "Feature", ...feature })),
    };
  }

  /** The placemarks, for WFS. They can only be read. */
  readonly features: FeatureSource = {
    describe: (layer) => this.#fileOf(layer).store.describe(layer),
    query: async (query, signal) => this.#fileOf(query.layer).store.query(query, signal),
    count: async (selection, signal) =>
      this.#fileOf(selection.layer).store.count(selection, signal),
  };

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
        return this.#statusOf(this.#fileOf(message.file));
      case "nodes":
        return this.#fileOf(message.file).nodes(message.node, message.offset ?? 0, message.limit);
      case "show":
        return this.#show(message, message.shown);
      case "place": {
        const file = this.#fileOf(message.file);
        return file.place(file.node(message.node));
      }
      case "proxy":
        return this.#setProxy(message.proxy);
    }
  }

  #add(source: KmlFile): LoadedFile {
    const { name, data } = source;
    if (this.#files.has(name)) {
      throw new MapWorkerError("DuplicateLayer", `There is a file "${name}" already`, name);
    }
    if (typeof data === "string" && !URL.canParse(data)) {
      throw new TypeError(`"${data}" is not a complete address, which the worker needs`);
    }
    const file = new LoadedFile(source, this.#web, this.#images, this.#options?.networkLinks);
    this.#files.set(name, file);
    return file;
  }

  #load(source: KmlFile): void {
    const file = this.#add(source);
    try {
      this.#host.layersChanged();
    } catch (error) {
      // Another plugin has a layer with this name.
      this.#files.delete(file.name);
      throw error;
    }
    this.#read(file);
  }

  /** Reads a file, and says how far it is. */
  #read(file: LoadedFile): void {
    let [lastLook, wait, lastProgress] = [performance.now(), FIRST_LOOK, 0];
    const onPiece = (): void => {
      const now = performance.now();
      if (now - lastLook > wait && file.box !== undefined) {
        [lastLook, wait] = [now, Math.min(wait * 2, LONGEST_WAIT)];
        this.#seen.add(file);
        this.#host.invalidate({ layer: file.name });
      }
      if (now - lastProgress > PROGRESS) {
        lastProgress = now;
        if (file.status.type === "loading") {
          this.#sendStatus(file);
        } else {
          this.#sendLinks(file);
        }
      }
    };
    const onLinks = (hasEnded: boolean, area?: BoundingBox): void => {
      if (this.#files.get(file.name) === file) {
        if (hasEnded) {
          this.#seen.add(file);
          this.#arrived(file, area);
        }
        this.#sendLinks(file);
      }
    };
    file.onLook = (area) => this.#arrived(file, area);
    void file.load(onPiece, onLinks).then(() => {
      if (this.#files.get(file.name) === file) {
        this.#seen.add(file);
        this.#host.invalidate({ layer: file.name });
        this.#sendStatus(file);
      }
    });
  }

  #remove(name: string): void {
    this.#stop(this.#fileOf(name));
    this.#files.delete(name);
    this.#host.layersChanged();
  }

  #show({ file: name, node }: KmlNodeRef, shown: boolean): void {
    const file = this.#fileOf(name);
    const box = file.boxOf(file.show(file.node(node), shown));
    if (box !== undefined) {
      this.#invalidate(file, box);
    }
  }

  #setProxy(proxy: string | undefined): void {
    this.#web.setProxy(proxy);
    for (const file of this.#files.values()) {
      file.retryLinks();
      if (file.images.retry()) {
        this.#host.invalidate({ layer: file.name });
        this.#sendImages(file);
      }
    }
  }

  #statusOf(file: LoadedFile): KmlStatus {
    const { status, box: bbox } = file;
    const isPlaced = status.type !== "failed" && bbox !== undefined && this.#seen.has(file);
    return isPlaced ? { ...status, bbox } : status;
  }

  #fileOf(layer: string): LoadedFile {
    const file = this.#files.get(layer);
    if (file === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no file "${layer}"`, layer);
    }
    return file;
  }

  async #shapes(
    file: LoadedFile,
    request: RenderRequest,
    {
      bbox,
      more = 0,
      view,
    }: { readonly bbox: BoundingBox; readonly more?: number; readonly view: View },
    signal: AbortSignal,
  ): Promise<readonly Shape[]> {
    return file.shapes(this.#degrees(request, bbox, this.#reach(file) + more), signal, view);
  }

  /** A box of an image in degrees, with a margin in pixels of the page. */
  #degrees(request: RenderRequest, bbox: BoundingBox, margin: number): BoundingBox {
    return toDegrees(projectionOf(request.crs), bbox, margin * resolutionOf(request));
  }

  /** The icons that some shapes need, as far as their images are there. */
  async #stamps(
    file: LoadedFile,
    shapes: readonly Shape[],
    pixelRatio: number,
  ): Promise<ReadonlyMap<number, Stamp>> {
    const stamps = new Map<number, Stamp>();
    const onDone = (): void => {
      this.#arrived(file, undefined);
      this.#sendImages(file);
    };
    for (const rule of new Set(shapes.map(({ rule: number = -1 }) => number))) {
      const icon = file.icons.get(rule);
      const found = icon && file.images.get(icon.href, onDone);
      if (icon === undefined || found?.type !== "ready") {
        continue;
      }
      const byRatio = this.#allStamps.get(icon) ?? new Map<number, Stamp>();
      this.#allStamps.set(icon, byRatio);
      const known = byRatio.get(pixelRatio);
      if (known === undefined) {
        await this.#images
          .use(found.blob, (picture) => byRatio.set(pixelRatio, stampOf(icon, picture, pixelRatio)))
          .catch((error: unknown) => file.images.failed(icon.href, error, onDone));
      }
      const stamp = byRatio.get(pixelRatio);
      if (stamp !== undefined) {
        stamps.set(rule, stamp);
      }
    }
    return stamps;
  }

  /** Puts the overlays of a file under its shapes. */
  async #under(
    shapes: PluginImage,
    file: LoadedFile,
    overlays: readonly Overlay[],
    request: RenderRequest,
    signal: AbortSignal,
  ): Promise<OffscreenCanvas> {
    const context = canvasOf(request.width, request.height);
    for (const overlay of overlays) {
      const { href, bbox } = overlay;
      if (href === undefined) {
        drawOverlay(context, request, overlay, undefined);
        continue;
      }
      const onDone = (): void => {
        this.#arrived(file, bbox);
        this.#sendImages(file);
      };
      // The shapes do not wait for a download. The image is drawn again when it is there.
      const isNew = file.missingImageOf(overlay.node) === undefined;
      const found = file.images.get(href, onDone);
      if (isNew && found.type === "loading") {
        // The page can say that it is loading.
        this.#sendImages(file);
      }
      if (found.type === "ready") {
        await this.#images
          .use(found.blob, (picture) => drawOverlay(context, request, overlay, picture))
          .catch((error: unknown) => file.images.failed(href, error, onDone));
        signal.throwIfAborted();
      } else if (found.type === "failed") {
        drawOutline(context, request, overlay);
      }
    }
    context.drawImage(shapes, 0, 0);
    return context.canvas;
  }

  /** How far a shape of a file can reach past its geometry, in pixels of the page. */
  #reach({ looks, icons }: LoadedFile): number {
    const most = looks.reduce((before, look) => Math.max(before, reachOf(look)), OUTLINE_REACH);
    return [...icons.values()].reduce((before, icon) => Math.max(before, reachOfIcon(icon)), most);
  }

  /** Something that was loaded is to be drawn. What a person does is drawn at once instead. */
  #arrived(file: LoadedFile, area: BoundingBox | undefined): void {
    if (this.#files.get(file.name) === file) {
      this.#arrivalsOf(file).add(area);
    }
  }

  #arrivalsOf(file: LoadedFile): Arrivals {
    const arrivals =
      this.#arrivals.get(file) ??
      new Arrivals((box) =>
        box === undefined
          ? this.#host.invalidate({ layer: file.name })
          : this.#invalidate(file, box),
      );
    this.#arrivals.set(file, arrivals);
    return arrivals;
  }

  #stop(file: LoadedFile): void {
    file.stop();
    this.#arrivals.get(file)?.stop();
    this.#arrivals.delete(file);
  }

  #invalidate(file: LoadedFile, box: BoundingBox): void {
    const margin = this.#reach(file) * this.#coarsest;
    const bbox = fromDegrees(projectionOf(WEB_MERCATOR), box, margin);
    this.#host.invalidate({ layer: file.name, crs: WEB_MERCATOR, bbox });
  }

  #sendStatus(file: LoadedFile): void {
    this.#host.send({ type: "status", file: file.name, status: this.#statusOf(file) });
  }

  #sendLinks({ name }: LoadedFile): void {
    this.#host.send({ type: "links", file: name });
  }

  #sendImages({ name }: LoadedFile): void {
    this.#host.send({ type: "images", file: name });
  }
}
