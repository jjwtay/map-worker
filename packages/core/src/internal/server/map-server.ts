/** Gives images, from the cache or by drawing. */
import type { PluginImage } from "../../plugin-types.js";
import type { DrawAnswer, RequestContext } from "../../protocol-types.js";
import type { DrawOptions, OutdatedArea } from "../../types.js";
import { asWorkerError, toData, MapWorkerError } from "../error.js";
import { type DrawRequest, drawRequest } from "./draw-request.js";
import { Drawing } from "./drawing.js";
import type { ImageStore } from "./image-store.js";
import type { Job } from "./later.js";
import { findLayers, type LayerPart, type OnlyForDrawing } from "./layer-part.js";
import { Limit } from "./limit.js";
import { mapKey } from "./map-key.js";
import { isOutdated, type Shown } from "./outdated.js";
import type { Offered, Registry } from "./registry.js";
import { stack } from "./stack.js";

/** The image without the layers that failed or are not done, and why they are missing. */
async function drawRest(drawing: Drawing, limit: Limit, request: DrawRequest): Promise<DrawAnswer> {
  const results = await Promise.allSettled(drawing.layers.map((layer) => limit.race(layer)));
  const images: PluginImage[] = [];
  const failed: MapWorkerError[] = [];
  for (const [index, result] of results.entries()) {
    if (result.status === "fulfilled") {
      images.push(result.value);
    } else {
      const layer = request.layers[index];
      const error = asWorkerError(result.reason, "PluginFailed", "Not drawn", layer);
      failed.push(new MapWorkerError(error.code, error.message, layer));
    }
  }
  return { image: await stack(images, request), failed: failed.map(toData) };
}

/** A plugin is only told of texts when there have to be none. */
const textsOf = ({ labels }: DrawRequest): OnlyForDrawing => (labels ? {} : { labels });

interface Current {
  readonly drawing: Drawing;
  readonly shown: Shown;
  /** Whether nobody has asked for it yet. */
  isAhead: boolean;
}

export class MapServer {
  readonly #registry: Registry;
  readonly #store: ImageStore;
  /** The drawings that a request can still join, by their key. */
  readonly #current = new Map<string, Current>();

  constructor(registry: Registry, store: ImageStore) {
    this.#registry = registry;
    this.#store = store;
  }

  /** @param offered - The plugins whose layers can be asked for. */
  async draw(options: DrawOptions, offered: Offered, context: RequestContext): Promise<DrawAnswer> {
    const request = drawRequest(options, this.#store.isWanted);
    const parts = findLayers(this.#registry, request, offered, textsOf(request));
    const key = request.cache ? mapKey(request) : undefined;
    const current = key === undefined ? undefined : this.#current.get(key);
    if (current !== undefined) {
      current.isAhead = false;
    }
    const running = current?.drawing;
    const kept = key === undefined || running !== undefined ? undefined : this.#store.find(key);
    if (kept !== undefined) {
      const image = await this.#store.copy(kept);
      // Without a copy, the cache has failed and is not asked again. The layers can have
      // changed in the meantime, so start over.
      return image === undefined ? this.draw(options, offered, context) : { image, failed: [] };
    }
    const drawing = running ?? this.#start(key, parts, request, false);
    drawing.join();
    if (key !== undefined) {
      // A layer that failed is tried again by the next request, while others are still drawn.
      drawing.finished().catch(() => this.#forget(key, drawing));
    }
    const limit = new Limit(context.signal, context.deadline);
    try {
      await limit.race(drawing.finished());
      return { image: await drawing.take(), failed: [] };
    } catch (error) {
      if (context.signal.aborted || context.onLayerError === "fail") {
        throw error;
      }
      return await drawRest(drawing, limit, request);
    } finally {
      limit.end();
      drawing.leave();
      if (key !== undefined && drawing.isAbandoned) {
        this.#forget(key, drawing);
      }
    }
  }

  /**
   * The jobs that draw images into the cache before anybody asks for them. Without a cache, there
   * are none.
   *
   * @param owner - Who wants them, since each has layers of its own.
   */
  jobs(maps: readonly DrawOptions[], offered: Offered, owner: number): readonly Job[] {
    return maps
      .map((options) => drawRequest(options, this.#store.isWanted))
      .filter(({ cache }) => cache && this.#store.isWanted)
      .map((request) => {
        const key = mapKey(request);
        return {
          key: `${owner} ${key}`,
          run: async (signal) => this.#drawAhead(key, request, offered, signal),
        };
      });
  }

  async #drawAhead(
    key: string,
    request: DrawRequest,
    offered: Offered,
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.#store.isOpen || this.#store.has(key)) {
      return;
    }
    const only = { ...textsOf(request), isAhead: true };
    const parts = findLayers(this.#registry, request, offered, only);
    const drawing = this.#current.get(key)?.drawing ?? this.#start(key, parts, request, true);
    drawing.join();
    const limit = new Limit(signal, undefined);
    try {
      await limit.race(drawing.finished());
    } finally {
      limit.end();
      // It goes on when a request has joined it.
      drawing.leave();
      if (drawing.isAbandoned) {
        this.#forget(key, drawing);
      }
    }
  }

  /** Drops the images that are not right any more, and keeps those out that are being drawn. */
  invalidate(area: OutdatedArea): void {
    const names = this.#registry.within(area.layer);
    for (const [key, { shown }] of this.#current) {
      if (isOutdated(shown, area, names)) {
        this.#current.delete(key);
      }
    }
    this.#store.deleteWhere((image) => isOutdated(image, area, names));
  }

  #start(
    key: string | undefined,
    parts: readonly LayerPart[],
    request: DrawRequest,
    isAhead: boolean,
  ): Drawing {
    if (key === undefined) {
      return new Drawing(parts, (images) => stack(images, request));
    }
    const { crs, bbox } = request;
    const shown: Shown = {
      layers: parts.flatMap(({ part: { layer, style } }) => [
        { layer, ...(style !== undefined && { style }) },
        // Which style those inside of it have is up to the plugin.
        ...[...this.#registry.within(layer)]
          .filter((name) => name !== layer)
          .map((name) => ({ layer: name })),
      ]),
      crs,
      bbox,
    };
    const drawing: Drawing = new Drawing(parts, async (images) => {
      const image = await stack(images, request);
      await this.#keep(key, drawing, image, shown);
      return image;
    });
    this.#current.set(key, { drawing, shown, isAhead });
    return drawing;
  }

  /** Puts a copy in the cache, unless the drawing was invalidated in the meantime. */
  async #keep(
    key: string,
    drawing: Drawing,
    image: ImageBitmap | Blob,
    shown: Shown,
  ): Promise<void> {
    if (this.#store.isOpen && this.#isCurrent(key, drawing)) {
      const isBitmap = image instanceof ImageBitmap;
      const copy = isBitmap ? await createImageBitmap(image) : image;
      if (this.#isCurrent(key, drawing)) {
        const bytes = isBitmap ? image.width * image.height * 4 : image.size;
        const isAhead = this.#current.get(key)?.isAhead === true;
        this.#store.write(key, { image: copy, bytes, ...shown, ...(isAhead && { isAhead }) });
      } else if (copy instanceof ImageBitmap) {
        copy.close();
      }
    }
    this.#forget(key, drawing);
  }

  #isCurrent(key: string, drawing: Drawing): boolean {
    return this.#current.get(key)?.drawing === drawing;
  }

  #forget(key: string, drawing: Drawing): void {
    if (this.#isCurrent(key, drawing)) {
      this.#current.delete(key);
    }
  }
}
