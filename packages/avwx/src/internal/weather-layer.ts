import { getCacheUrl } from "@avwx-ts/request";
import { yieldToMessages } from "@map-worker/core/plugin";

import type { AvwxLayer, AvwxStatus } from "../types.js";
import { Alarm } from "./alarm.js";
import { Feed } from "./feed.js";
import { labelSize } from "./label.js";
import { type Labels, placeLabels } from "./label-layout.js";
import { PRODUCTS } from "./products.js";
import { ReportLayer } from "./report-layer.js";
import type { ProductReader } from "./report.js";
import { textOf } from "./unpacked.js";
import type { Download } from "./web.js";

interface WeatherLayerOptions {
  readonly download: Download;
  readonly base: string | undefined;
  readonly everyMs: number;
  /** Is told when other reports are shown. */
  readonly onChanged: () => void;
  readonly onStatus: (status: AvwxStatus) => void;
}

const isSameFile = (a: Uint8Array, b: Uint8Array | undefined): boolean =>
  a.length === b?.length && a.every((byte, index) => byte === b[index]);

/** For how many scales the places of the texts are kept. */
const MOST_SCALES = 40;

const iso = (time: number): string => new Date(time).toISOString();

/** A layer that keeps itself up to date. */
export class WeatherLayer {
  readonly title: string;
  readonly reports: ReportLayer;
  readonly #url: string;
  readonly #reader: ProductReader;
  readonly #options: WeatherLayerOptions;
  readonly #feed: Feed;
  readonly #next = new Alarm();
  readonly #labels = new Map<string, Labels>();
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

  /** Where the texts go at a scale: the same for all images that have it. */
  labels(crs: string, resolution: number): Labels {
    // The images beside each other can differ in the last digits.
    const rounded = Number(resolution.toPrecision(6));
    const key = `${crs} ${rounded}`;
    let labels = this.#labels.get(key);
    if (labels === undefined) {
      if (this.#labels.size >= MOST_SCALES) {
        this.#labels.clear();
      }
      labels = placeLabels(this.reports.reports, { crs, resolution: rounded }, labelSize);
      this.#labels.set(key, labels);
    }
    return labels;
  }

  start(): void {
    this.#feed.start();
  }

  async refresh(): Promise<void> {
    return this.#feed.refresh();
  }

  stop(): void {
    this.#feed.stop();
    this.#next.clear();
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

  #changed(isChanged: boolean): void {
    if (isChanged) {
      this.#labels.clear();
      this.#options.onChanged();
    }
    const { nextChange } = this.reports;
    if (nextChange === undefined) {
      this.#next.clear();
    } else {
      this.#next.set(nextChange, () => void this.#update());
    }
  }

  async #update(): Promise<void> {
    this.#changed(await this.reports.update(Date.now()));
    if (this.#status.type !== "loading") {
      this.#tell({ ...this.#status, reports: this.reports.size });
    }
  }
}
