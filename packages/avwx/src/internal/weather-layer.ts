import { getCacheUrl } from "@avwx-ts/request";
import { type BoundingBox, yieldToMessages } from "@map-worker/core/plugin";

import type { AvwxLayer, AvwxStatus } from "../types.js";
import { Alarm } from "./alarm.js";
import { Feed } from "./feed.js";
import { PRODUCTS } from "./products.js";
import { ReportLayer } from "./report-layer.js";
import type { ProductReader } from "./report.js";
import { textOf } from "./unpacked.js";
import type { Download } from "./web.js";

interface WeatherLayerOptions {
  readonly download: Download;
  readonly base: string | undefined;
  readonly everyMs: number;
  /** Is told in which boxes, in degrees, the layer is different. */
  readonly onChanged: (boxes: readonly BoundingBox[]) => void;
  readonly onStatus: (status: AvwxStatus) => void;
}

const isSameFile = (a: Uint8Array, b: Uint8Array | undefined): boolean =>
  a.length === b?.length && a.every((byte, index) => byte === b[index]);

const iso = (time: number): string => new Date(time).toISOString();

/** A layer that keeps itself up to date. */
export class WeatherLayer {
  readonly title: string;
  readonly reports: ReportLayer;
  readonly #url: string;
  readonly #reader: ProductReader;
  readonly #options: WeatherLayerOptions;
  readonly #feed: Feed;
  readonly #ends = new Alarm();
  #status: AvwxStatus = { type: "loading" };
  #file: Uint8Array | undefined;
  #loadedAt: number | undefined;
  #problems = 0;

  constructor({ product, name = product, title }: AvwxLayer, options: WeatherLayerOptions) {
    const { base, everyMs } = options;
    this.#reader = PRODUCTS[product];
    this.title = title ?? this.#reader.title;
    this.reports = new ReportLayer(name, this.#reader.fields);
    this.#url = getCacheUrl(product, base === undefined ? {} : { base });
    this.#options = options;
    this.#feed = new Feed({
      everyMs,
      load: async (signal) => this.#load(signal),
      onFailed: (error, retryAt) => {
        const loadedAt = this.#loadedAt;
        this.#tell({
          type: "failed",
          message: error instanceof Error ? error.message : String(error),
          ...(loadedAt !== undefined && { loadedAt: iso(loadedAt) }),
          reports: this.reports.size,
          retryAt: iso(retryAt),
        });
      },
    });
  }

  get status(): AvwxStatus {
    return this.#status;
  }

  start(): void {
    this.#feed.start();
  }

  async refresh(): Promise<void> {
    return this.#feed.refresh();
  }

  stop(): void {
    this.#feed.stop();
    this.#ends.clear();
  }

  async #load(signal: AbortSignal): Promise<void> {
    const file = await this.#options.download(this.#url, signal);
    signal.throwIfAborted();
    if (!isSameFile(file, this.#file)) {
      const xml = await textOf(file);
      // Reading it is one step, so let images that wait go first.
      await yieldToMessages();
      signal.throwIfAborted();
      const { reports, problems } = this.#reader.read(xml);
      const changed = await this.reports.replace(reports, Date.now());
      this.#file = file;
      this.#problems = problems;
      this.#changed(changed);
    }
    this.#loadedAt = Date.now();
    this.#tell({
      type: "loaded",
      loadedAt: iso(this.#loadedAt),
      reports: this.reports.size,
      problems: this.#problems,
    });
  }

  #tell(status: AvwxStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }

  #changed(boxes: readonly BoundingBox[]): void {
    if (boxes.length > 0) {
      this.#options.onChanged(boxes);
    }
    const { nextEnd } = this.reports;
    if (nextEnd === undefined) {
      this.#ends.clear();
    } else {
      this.#ends.set(nextEnd, () => void this.#removeOver());
    }
  }

  async #removeOver(): Promise<void> {
    this.#changed(await this.reports.removeOver(Date.now()));
    if (this.#status.type !== "loading") {
      this.#tell({ ...this.#status, reports: this.reports.size });
    }
  }
}
