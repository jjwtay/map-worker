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

import type { KmlContract, KmlOptions, KmlSource, NodeRef, TreeRow } from "../contract.js";
import { KmlFile } from "./kml-file.js";
import { type Icon, reachOfIcon } from "./icon.js";
import { drawIcons, iconsAt, type Stamp, stampOf } from "./icon-drawing.js";
import { Images } from "./images.js";
import type { Overlay } from "./overlay.js";
import { canvasOf, drawOutline, drawOverlay, OUTLINE_REACH } from "./overlay-drawing.js";
import { originalOf } from "./save.js";
import type { TreeNode } from "./tree.js";
import { type Fetcher, Web } from "./web.js";

type Found = KmlContract["info"]["application/geo+json"];
type Event = KmlContract["events"];

/** How long to wait before the map and the tree show more of a file that is loading. It doubles. */
const FIRST_LOOK = 400;
const LONGEST_WAIT = 10_000;
/** How often the page hears how far a file is. */
const PROGRESS = 200;

/** The points that have an icon now, and all else. A point whose icon is loading is in neither. */
function split(
  shapes: readonly Shape[],
  file: KmlFile,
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

class KmlPlugin implements LayerPlugin<KmlContract> {
  readonly infoFormats = ["application/geo+json"] as const;
  readonly #host: PluginHost<KmlContract>;
  readonly #files = new Map<number, KmlFile>();
  readonly #images = new Images();
  /** Each icon in its size and color, by the pixels that one of the page has. */
  readonly #allStamps = new WeakMap<Icon, Map<number, Stamp>>();
  readonly #web: Web;
  readonly #saving = new Map<string, AbortController>();
  #nextId = 1;
  /** The most units of web mercator that a pixel had in any image. */
  #coarsest = 0;

  constructor(host: PluginHost<KmlContract>, options: KmlOptions | undefined, fetcher?: Fetcher) {
    this.#host = host;
    this.#web = new Web(options?.proxy, fetcher);
  }

  layers(): readonly MapLayer[] {
    return [...this.#files.values()].map(({ layer, tree }) => ({
      name: layer,
      title: tree.root.name,
      crs: DRAWABLE_CRSS,
      queryable: true,
    }));
  }

  dispose(): void {
    for (const file of this.#files.values()) {
      file.stop();
    }
    for (const saving of this.#saving.values()) {
      saving.abort();
    }
  }

  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const start = performance.now();
    if (request.crs === WEB_MERCATOR) {
      this.#coarsest = Math.max(this.#coarsest, resolutionOf(request));
    }
    const file = this.#fileOf(request.layer);
    const shapes = await this.#shapes(file, request, request.bbox, 0, signal);
    const overlays = file.overlays(this.#degrees(request, request.bbox, OUTLINE_REACH));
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
    const milliseconds = performance.now() - start;
    this.#send({ type: "kml:drawn", shapes: shapes.length + overlays.length, milliseconds });
    return image;
  }

  async featureInfo(
    request: InfoRequest<"application/geo+json">,
    signal: AbortSignal,
  ): Promise<Found | undefined> {
    const { layer, bbox, width, height, i, j, featureCount: count } = request;
    const file = this.#fileOf(layer);
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const pixel = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const near = await this.#shapes(file, request, pixel, CLICK_TOLERANCE, signal);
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

  onRequest(
    message: RequestMessage<KmlContract, RequestType<KmlContract>>,
  ):
    | RequestAnswer<KmlContract, RequestType<KmlContract>>
    | Promise<RequestAnswer<KmlContract, RequestType<KmlContract>>> {
    switch (message.type) {
      case "kml:load":
        return this.#load(message.source);
      case "kml:remove":
        return this.#remove(message.file);
      case "kml:rows":
        return this.#rows(message.offset, message.limit);
      case "kml:open": {
        const { file, node } = this.#find(message);
        file.tree.setOpen(node, message.open);
        return this.#changed();
      }
      case "kml:show": {
        const { file, node } = this.#find(message);
        const box = file.boxOf(file.tree.setShown(node, message.shown));
        if (box !== undefined) {
          this.#invalidate(file, box);
        }
        return this.#changed();
      }
      case "kml:proxy":
        return this.#setProxy(message.proxy);
      case "kml:save":
        return this.#save(message.saving, message.from);
      case "kml:cancel":
        return this.#saving.get(message.saving)?.abort();
      case "kml:place": {
        const { file, node } = this.#find(message);
        return file.place(node);
      }
    }
  }

  #load(source: KmlSource): void {
    const file = new KmlFile(this.#nextId, source, this.#web, this.#images);
    this.#nextId += 1;
    this.#files.set(file.id, file);
    this.#host.layersChanged();
    this.#changed();

    let [lastLook, wait, lastProgress] = [performance.now(), FIRST_LOOK, 0];
    let isPlaced = false;
    const onPiece = (): void => {
      const now = performance.now();
      if (now - lastLook > wait && file.box !== undefined) {
        [lastLook, wait] = [now, Math.min(wait * 2, LONGEST_WAIT)];
        this.#host.invalidate({ layer: file.layer });
        if (!isPlaced) {
          isPlaced = true;
          this.#send({ type: "kml:placed", file: file.id, bbox: file.box, loaded: false });
        }
      }
      if (now - lastProgress > PROGRESS) {
        lastProgress = now;
        this.#changed();
      }
    };
    void file.load(onPiece).then(() => {
      if (this.#files.get(file.id) === file) {
        this.#host.invalidate({ layer: file.layer });
        if (file.box !== undefined) {
          this.#send({ type: "kml:placed", file: file.id, bbox: file.box, loaded: true });
        }
        this.#changed();
      }
    });
  }

  #remove(id: number): void {
    this.#files.get(id)?.stop();
    this.#files.delete(id);
    // The page has to hear it first, so that it does not ask for a layer that is gone.
    this.#changed();
    this.#host.layersChanged();
  }

  #rows(
    offset: number,
    limit: number,
  ): { readonly total: number; readonly rows: readonly TreeRow[] } {
    let total = 0;
    const rows: TreeRow[] = [];
    // The last file is on top of the map, so it is at the top of the tree.
    for (const file of [...this.#files.values()].toReversed()) {
      const { id, tree, status } = file;
      const from = Math.max(0, offset - total);
      const count = Math.max(0, limit - rows.length);
      if (from < tree.rows) {
        for (const row of tree.slice(from, count)) {
          const image = file.missingImageOf(row.node);
          rows.push({
            file: id,
            ...row,
            ...(row.node === 0 && { status }),
            ...(image !== undefined && { image }),
          });
        }
      }
      total += tree.rows;
    }
    return { total, rows };
  }

  #find({ file: id, node }: NodeRef): { readonly file: KmlFile; readonly node: TreeNode } {
    const file = this.#files.get(id);
    const found = file?.tree.get(node);
    if (file === undefined || found === undefined) {
      throw new Error(`There is no node ${node} of a file ${id}`);
    }
    return { file, node: found };
  }

  #fileOf(layer: string): KmlFile {
    for (const file of this.#files.values()) {
      if (file.layer === layer) {
        return file;
      }
    }
    throw new MapWorkerError("LayerNotDefined", `There is no layer "${layer}"`, layer);
  }

  async #shapes(
    file: KmlFile,
    request: RenderRequest,
    bbox: BoundingBox,
    more: number,
    signal: AbortSignal,
  ): Promise<readonly Shape[]> {
    return file.shapes(this.#degrees(request, bbox, this.#reach(file) + more), signal);
  }

  /** A box of an image in degrees, with a margin in pixels of the page. */
  #degrees(request: RenderRequest, bbox: BoundingBox, margin: number): BoundingBox {
    return toDegrees(projectionOf(request.crs), bbox, margin * resolutionOf(request));
  }

  /** The icons that some shapes need, as far as their images are there. */
  async #stamps(
    file: KmlFile,
    shapes: readonly Shape[],
    pixelRatio: number,
  ): Promise<ReadonlyMap<number, Stamp>> {
    const stamps = new Map<number, Stamp>();
    const onDone = (): void => {
      this.#host.invalidate({ layer: file.layer });
      this.#changed();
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
    file: KmlFile,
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
        this.#invalidate(file, bbox);
        this.#changed();
      };
      // The shapes do not wait for a download. The image is drawn again when it is there.
      const isNew = file.missingImageOf(overlay.node) === undefined;
      const found = file.images.get(href, onDone);
      if (isNew && found.type === "loading") {
        // The tree says that it is loading.
        this.#changed();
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

  #setProxy(proxy: string | undefined): void {
    this.#web.setProxy(proxy);
    for (const file of this.#files.values()) {
      if (file.images.retry()) {
        this.#host.invalidate({ layer: file.layer });
      }
    }
    this.#changed();
  }

  async #save(
    saving: string,
    from: KmlSource | number,
  ): Promise<{ readonly name: string; readonly file: Blob }> {
    const source = typeof from === "number" ? this.#files.get(from)?.source : from;
    if (source === undefined) {
      throw new Error("The file is not there any more");
    }
    const control = new AbortController();
    this.#saving.get(saving)?.abort();
    this.#saving.set(saving, control);
    let last = 0;
    const onProgress = (bytes: number, total: number | undefined): void => {
      const now = performance.now();
      if (now - last > PROGRESS) {
        last = now;
        this.#send({ type: "kml:saving", saving, bytes, ...(total !== undefined && { total }) });
      }
    };
    try {
      return await originalOf(source, this.#web, onProgress, control.signal);
    } finally {
      if (this.#saving.get(saving) === control) {
        this.#saving.delete(saving);
      }
    }
  }

  /** How far a shape of a file can reach past its geometry, in pixels of the page. */
  #reach({ looks, icons }: KmlFile): number {
    const most = looks.reduce((before, look) => Math.max(before, reachOf(look)), OUTLINE_REACH);
    return [...icons.values()].reduce((before, icon) => Math.max(before, reachOfIcon(icon)), most);
  }

  #invalidate(file: KmlFile, box: BoundingBox): void {
    const margin = this.#reach(file) * this.#coarsest;
    const bbox = fromDegrees(projectionOf(WEB_MERCATOR), box, margin);
    this.#host.invalidate({ layer: file.layer, crs: WEB_MERCATOR, bbox });
  }

  #changed(): void {
    this.#send({ type: "kml:changed", layers: this.layers().map(({ name }) => name) });
  }

  #send(event: Event): void {
    this.#host.send(event);
  }
}

/**
 * Makes the plugin with a fetcher of your own, for all downloads from other sites:
 *
 * ```ts
 * export default kmlPlugin({ fetch: (url, init) => fetch(myProxy(url), { ...init, headers }) });
 * ```
 */
export const kmlPlugin =
  ({ fetch: fetcher }: { readonly fetch?: Fetcher } = {}) =>
  (host: PluginHost<KmlContract>, options: KmlOptions | undefined): LayerPlugin<KmlContract> =>
    new KmlPlugin(host, options, fetcher);

export default kmlPlugin();
