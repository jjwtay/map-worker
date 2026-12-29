import { getCacheUrl, type Product } from "@avwx-ts/request";
import { type BoundingBox, type FeatureField, yieldToMessages } from "@map-worker/core/plugin";
import {
  CLICK_TOLERANCE,
  type DrawingView,
  projectionOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/features/drawing";
import type { MemoryStore } from "@map-worker/features/store";

import type { AvwxStatus } from "../types.js";
import { Alarm } from "./alarm.js";
import { Feed } from "./feed.js";
import type { Legend } from "./legend.js";
import type { Painter, Pixel } from "./painter.js";
import { type DrawnReport, ReportLayer } from "./report-layer.js";
import type { ReadReports, Report } from "./report.js";
import { textOf } from "./unpacked.js";
import type { Download } from "./web.js";

/** What makes a layer of the files of a product. */
export interface ProductReader<R extends Report> {
  readonly title: string;
  readonly fields: readonly FeatureField[];
  /** Throws when it is not a file of this product. */
  readonly read: (xml: string, signal: AbortSignal) => ReadReports<R> | Promise<ReadReports<R>>;
  readonly painter: Painter<R>;
  readonly legend: Legend;
  /**
   * Another file, which says which reports go first when there is no room for all. When it cannot be
   * loaded, none do, and the layer works as well.
   */
  readonly preferred?: {
    readonly product: Product;
    readonly everyMs: number;
    readonly read: (xml: string) => ReadonlySet<string>;
  };
}

export interface WeatherLayerOptions {
  readonly product: Exclude<Product, "taf" | "station">;
  readonly name: string;
  readonly title: string | undefined;
  readonly download: Download;
  readonly base: string | undefined;
  readonly everyMs: number;
  /** Is told when other reports are shown. */
  readonly onChanged: () => void;
  readonly onStatus: (status: AvwxStatus) => void;
}

const isSameFile = (a: Uint8Array, b: Uint8Array | undefined): boolean =>
  a.length === b?.length && a.every((byte, index) => byte === b[index]);

const iso = (time: number): string => new Date(time).toISOString();

/** A layer that keeps itself up to date, whatever its reports are. */
export interface WeatherSource {
  readonly title: string;
  /** The reports, for protocols. */
  readonly store: MemoryStore;
  readonly status: AvwxStatus;
  readonly legend: Legend;
  readonly start: () => void;
  readonly refresh: () => Promise<void>;
  readonly stop: () => void;
  readonly render: (request: DrawingView, signal: AbortSignal) => Promise<OffscreenCanvas>;
  /** The ids of the reports at a pixel, the topmost first. */
  readonly idsAt: (
    request: DrawingView,
    pixel: Pixel,
    signal: AbortSignal,
  ) => Promise<readonly string[]>;
}

/** The layer of a product. */
export class WeatherLayer<R extends Report> implements WeatherSource {
  readonly title: string;
  readonly legend: Legend;
  readonly #reports: ReportLayer<R>;
  readonly #painter: Painter<R>;
  readonly #url: string;
  readonly #reader: ProductReader<R>;
  readonly #options: WeatherLayerOptions;
  readonly #feeds: readonly Feed[];
  readonly #feed: Feed;
  readonly #next = new Alarm();
  #status: AvwxStatus = { type: "loading" };
  #file: Uint8Array | undefined;
  #loadedAt: number | undefined;
  #problems = 0;

  constructor(reader: ProductReader<R>, options: WeatherLayerOptions) {
    const { product, name, title = reader.title, everyMs } = options;
    this.#reader = reader;
    this.#options = options;
    this.#painter = reader.painter;
    this.title = title;
    this.legend = reader.legend;
    this.#reports = new ReportLayer(name, reader.fields);
    this.#url = this.#urlOf(product);
    this.#feed = new Feed({
      everyMs,
      load: async (signal) => this.#load(signal),
      onFailed: (error, retryAt) => {
        const loadedAt = this.#loadedAt;
        this.#tell({
          type: "failed",
          message: error instanceof Error ? error.message : String(error),
          ...(loadedAt !== undefined && { loadedAt: iso(loadedAt) }),
          reports: this.#reports.size,
          retryAt: iso(retryAt),
        });
      },
    });
    const { preferred } = reader;
    this.#feeds =
      preferred === undefined
        ? [this.#feed]
        : [
            this.#feed,
            new Feed({
              everyMs: preferred.everyMs,
              load: async (signal) => this.#loadPreferred(preferred, signal),
              onFailed: () => {},
            }),
          ];
  }

  get status(): AvwxStatus {
    return this.#status;
  }

  get store(): MemoryStore {
    return this.#reports.store;
  }

  async render(request: DrawingView, signal: AbortSignal): Promise<OffscreenCanvas> {
    const drawn = await this.#drawnIn(request, request.bbox, 0, signal);
    return this.#painter.draw(drawn, request, signal);
  }

  async idsAt(request: DrawingView, pixel: Pixel, signal: AbortSignal): Promise<readonly string[]> {
    const { bbox, width, height } = request;
    const { i, j } = pixel;
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const box = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const near = await this.#drawnIn(request, box, CLICK_TOLERANCE, signal);
    return this.#painter.idsAt(near, request, pixel);
  }

  start(): void {
    for (const feed of this.#feeds) {
      feed.start();
    }
  }

  async refresh(): Promise<void> {
    return this.#feed.refresh();
  }

  stop(): void {
    for (const feed of this.#feeds) {
      feed.stop();
    }
    this.#next.clear();
  }

  #urlOf(product: Product): string {
    const { base } = this.#options;
    return getCacheUrl(product, base === undefined ? {} : { base });
  }

  async #loadPreferred(
    { product, read }: NonNullable<ProductReader<R>["preferred"]>,
    signal: AbortSignal,
  ): Promise<void> {
    const xml = await textOf(await this.#options.download(this.#urlOf(product), signal));
    await yieldToMessages();
    signal.throwIfAborted();
    this.#painter.prefer?.(read(xml));
    this.#options.onChanged();
  }

  async #load(signal: AbortSignal): Promise<void> {
    const file = await this.#options.download(this.#url, signal);
    signal.throwIfAborted();
    if (!isSameFile(file, this.#file)) {
      const xml = await textOf(file);
      // Reading it is one step, so let images that wait go first.
      await yieldToMessages();
      signal.throwIfAborted();
      const { reports, problems } = await this.#reader.read(xml, signal);
      signal.throwIfAborted();
      const changed = await this.#reports.replace(reports, Date.now());
      this.#file = file;
      this.#problems = problems;
      this.#changed(changed);
    }
    this.#loadedAt = Date.now();
    this.#tell({
      type: "loaded",
      loadedAt: iso(this.#loadedAt),
      reports: this.#reports.size,
      problems: this.#problems,
    });
  }

  #tell(status: AvwxStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }

  #changed(isChanged: boolean): void {
    if (isChanged) {
      this.#painter.show(this.#reports.reports);
      this.#options.onChanged();
    }
    const { nextChange } = this.#reports;
    if (nextChange === undefined) {
      this.#next.clear();
    } else {
      this.#next.set(nextChange, () => void this.#update());
    }
  }

  async #update(): Promise<void> {
    this.#changed(await this.#reports.update(Date.now()));
    if (this.#status.type !== "loading") {
      this.#tell({ ...this.#status, reports: this.#reports.size });
    }
  }

  /** The reports in a box of a map, or that reach into it, and up to `more` pixels of the page from it. */
  async #drawnIn(
    request: DrawingView,
    bbox: BoundingBox,
    more: number,
    signal: AbortSignal,
  ): Promise<readonly DrawnReport<R>[]> {
    const margin = (this.#painter.reach() + more) * resolutionOf(request);
    return this.#reports.drawnIn(toDegrees(projectionOf(request.crs), bbox, margin), signal);
  }
}
