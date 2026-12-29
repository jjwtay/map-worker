import type { BoundingBox } from "@map-worker/core/plugin";
import {
  CLICK_TOLERANCE,
  type DrawingView,
  type Pixel,
  projectionOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/features/drawing";
import { Alarm, type DrawnReport, Feed, ReportLayer } from "@map-worker/features/live";
import type { MemoryStore } from "@map-worker/features/store";

import type { CapAlertsLayer, CapAlertsStatus } from "../types.js";
import { alertPainter } from "./alert-painter.js";
import { Inbox } from "./inbox.js";
import { ALERT_FIELDS, type AlertReport, nextLook, ReportMaker, shownAt } from "./reports.js";
import { Shapes } from "./shapes.js";
import { type Download, downloader } from "./web.js";

/** The first loading can be of many hundred alerts. */
const LIMIT = 10 * 60_000;

export interface AlertLayerOptions extends CapAlertsLayer {
  readonly download: Download;
  readonly everyMs: number;
  /** Is told when other alerts are shown. */
  readonly onChanged: () => void;
  readonly onStatus: (status: CapAlertsStatus) => void;
}

const iso = (time: number): string => new Date(time).toISOString();

/** A layer that keeps its alerts up to date. */
export class AlertLayer {
  readonly title: string;
  readonly #options: AlertLayerOptions;
  readonly #inbox: Inbox;
  readonly #reports: ReportLayer<AlertReport>;
  readonly #painter = alertPainter();
  readonly #feed: Feed;
  readonly #next = new Alarm();
  #status: CapAlertsStatus = { type: "loading", alerts: 0 };
  #loadedAt: number | undefined;
  readonly #shapes: Shapes | undefined;
  #maker: ReportMaker;
  /** Is done when all is shown that was to be shown so far. It never rejects. */
  #showing: Promise<void> = Promise.resolve();
  /** The loading of the shapes. It never rejects. */
  #gettingShapes: Promise<void> | undefined;
  #shapesProblem: string | undefined;
  readonly #stopped = new AbortController();

  constructor(options: AlertLayerOptions) {
    const { name, title = name, feed, download, everyMs, languages = [], shapes = {} } = options;
    const [file, another] = Object.entries(shapes);
    if (another !== undefined) {
      throw new TypeError(`The layer "${name}" has shapes for more than one kind of code`);
    }
    this.title = title;
    this.#options = options;
    this.#inbox = new Inbox(feed, download);
    // It is a file of the application, which needs no way around.
    this.#shapes = file && new Shapes(...file, downloader({}));
    this.#maker = new ReportMaker({ languages });
    this.#reports = new ReportLayer(name, ALERT_FIELDS);
    this.#feed = new Feed({
      everyMs,
      limitMs: LIMIT,
      load: async (signal) => this.#load(signal),
      onFailed: (error, retryAt) => {
        const loadedAt = this.#loadedAt;
        this.#tell({
          type: "failed",
          message: error instanceof Error ? error.message : String(error),
          ...(loadedAt !== undefined && { loadedAt: iso(loadedAt) }),
          ...this.#counts(),
          retryAt: iso(retryAt),
        });
      },
    });
  }

  get status(): CapAlertsStatus {
    return this.#status;
  }

  /** The alerts in force, for protocols. */
  get store(): MemoryStore {
    return this.#reports.store;
  }

  async render(request: DrawingView, signal: AbortSignal): Promise<OffscreenCanvas> {
    const drawn = await this.#drawnIn(request, request.bbox, 0, signal);
    return this.#painter.draw(drawn, request, signal);
  }

  /** The ids of the alerts at a pixel, the topmost first. */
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
    this.#feed.start();
  }

  async refresh(): Promise<void> {
    return this.#feed.refresh();
  }

  stop(): void {
    this.#feed.stop();
    this.#next.clear();
    this.#stopped.abort();
  }

  async #load(signal: AbortSignal): Promise<void> {
    if (this.#shapesProblem !== undefined) {
      this.#shapesProblem = undefined;
      this.#gettingShapes = undefined;
    }
    await this.#inbox.load(signal, () => {
      // What is wrong here is so at the end as well, where it is said.
      this.#update().catch(() => {});
    });
    signal.throwIfAborted();
    this.#loadedAt = Date.now();
    await this.#show();
    await this.#gettingShapes;
    signal.throwIfAborted();
    const shapesProblem = this.#shapesProblem;
    this.#tell({
      type: "loaded",
      loadedAt: iso(this.#loadedAt),
      ...this.#counts(),
      problems: this.#inbox.problems,
      ...(shapesProblem !== undefined && { shapesProblem }),
    });
  }

  #counts(): { readonly alerts: number; readonly withoutShape: number } {
    let withoutShape = 0;
    for (const { geometry } of this.#reports.reports) {
      withoutShape += geometry === null ? 1 : 0;
    }
    return { alerts: this.#reports.size, withoutShape };
  }

  #tell(status: CapAlertsStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }

  /** Shows what is in force now, after what is being shown already. */
  async #show(): Promise<void> {
    const shown = this.#showing.then(async () => this.#showNow());
    this.#showing = shown.catch(() => {});
    return shown;
  }

  /** Shows what is in force, and looks again when the next one can be over. */
  async #showNow(): Promise<void> {
    const now = Date.now();
    const loadedAt = this.#loadedAt ?? now;
    const { alerts } = this.#inbox;
    const reports = await this.#maker.reportsOf(shownAt(alerts, now, loadedAt));
    if (reports.some(({ geometry }) => geometry === null)) {
      this.#gettingShapes ??= this.#getShapes();
    }
    this.#next.set(nextLook(alerts, now, loadedAt), () => {
      this.#update().catch(() => {});
    });
    if (await this.#reports.replace(reports, now)) {
      this.#painter.show(this.#reports.reports);
      this.#options.onChanged();
    }
  }

  /** Loads the shapes, and shows the alerts that need them. */
  async #getShapes(): Promise<void> {
    const shapes = this.#shapes;
    if (shapes === undefined) {
      return;
    }
    try {
      await shapes.load(this.#stopped.signal);
      const { languages = [] } = this.#options;
      this.#maker = new ReportMaker({ languages, shapeOf: shapes.shapeOf });
      await this.#show();
    } catch (error) {
      this.#shapesProblem = error instanceof Error ? error.message : String(error);
    }
  }

  /** Shows what is in force now, and says so when that changes the status. */
  async #update(): Promise<void> {
    await this.#show();
    const status = this.#status;
    const { alerts, withoutShape } = this.#counts();
    if (status.type === "loading") {
      this.#tell({ type: "loading", alerts, missing: this.#inbox.missing });
    } else if (status.alerts !== alerts || status.withoutShape !== withoutShape) {
      this.#tell({ ...status, alerts, withoutShape });
    }
  }

  /** The alerts in a box of a map, or that reach into it, and up to `more` pixels of the page from it. */
  async #drawnIn(
    request: DrawingView,
    bbox: BoundingBox,
    more: number,
    signal: AbortSignal,
  ): Promise<readonly DrawnReport<AlertReport>[]> {
    const margin = (this.#painter.reach() + more) * resolutionOf(request);
    return this.#reports.drawnIn(toDegrees(projectionOf(request.crs), bbox, margin), signal);
  }
}
