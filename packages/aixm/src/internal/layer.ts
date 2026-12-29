/** One layer: some types of features, and how they look. */
import type { ChartRole } from "@aixm-ts/symbols";
import type { BoundingBox, LegendEntry, LegendRequest } from "@map-worker/core/plugin";
import {
  CLICK_TOLERANCE,
  type DrawingView,
  type Pixel,
  projectionOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/toolkit/drawing";
import { type DrawnReport, ReportLayer } from "@map-worker/toolkit/live";
import { Pace } from "@map-worker/toolkit/loading";
import type { MemoryStore } from "@map-worker/toolkit/store";

import type { AixmLayer } from "../types.js";
import { FIELDS } from "./fields.js";
import type { Item } from "./items.js";
import { aixmLegend } from "./legend.js";
import { aixmPainter } from "./painter.js";
import { type AixmReport, reportOf } from "./reports.js";
import { largestFor } from "./scales.js";

/** A report, and what it was made of. */
interface Made {
  readonly item: Item;
  /** The role, and what affects it. */
  readonly context: string;
  readonly report: AixmReport;
}

export class Layer {
  readonly name: string;
  readonly title: string;
  readonly #source: AixmLayer;
  readonly #types: ReadonlySet<string> | undefined;
  readonly #reports: ReportLayer<AixmReport>;
  readonly #painter;
  #made: ReadonlyMap<string, Made> = new Map();

  constructor(source: AixmLayer) {
    const { name, title = name, types, maxScaleDenominators } = source;
    this.name = name;
    this.title = title;
    this.#source = source;
    this.#types = types && new Set(types);
    this.#reports = new ReportLayer(name, FIELDS);
    this.#painter = aixmPainter((type) => largestFor(type, maxScaleDenominators));
  }

  /** All of its features, for protocols. */
  get store(): MemoryStore {
    return this.#reports.store;
  }

  /** Has these items from now on, as far as they are of its types. Says whether anything is different. */
  async update(
    items: Iterable<Item>,
    roles: ReadonlyMap<string, ChartRole>,
    affectedBy: (item: Item) => readonly string[],
    signal: AbortSignal,
  ): Promise<boolean> {
    const pace = new Pace(signal);
    const next = new Map<string, Made>();
    let isDifferent = false;
    for (const item of items) {
      if (this.#types?.has(item.type) === false) {
        continue;
      }
      const role = roles.get(item.key);
      const changedBy = affectedBy(item);
      const context = JSON.stringify([role, changedBy]);
      const before = this.#made.get(item.id);
      if (before?.item === item && before.context === context) {
        next.set(item.id, before);
      } else {
        isDifferent = true;
        const report = reportOf(item, role, changedBy, this.#source);
        next.set(item.id, { item, context, report });
        if (pace.isTired()) {
          await pace.rest();
        }
      }
    }
    if (!isDifferent && next.size === this.#made.size) {
      return false;
    }
    const reports = Array.from(next.values(), ({ report }) => report);
    await this.#reports.replace(reports, 0);
    this.#made = next;
    this.#painter.show(reports);
    return true;
  }

  legend(request: LegendRequest): readonly LegendEntry[] {
    return aixmLegend(this.#source, request);
  }

  async render(request: DrawingView, signal: AbortSignal): Promise<OffscreenCanvas> {
    const drawn = await this.#drawnIn(request, request.bbox, 0, signal);
    return this.#painter.draw(drawn, request, signal);
  }

  /** The ids of the features at a pixel, the topmost first. */
  async idsAt(request: DrawingView, pixel: Pixel, signal: AbortSignal): Promise<readonly string[]> {
    const { bbox, width, height } = request;
    const { i, j } = pixel;
    const [west, south, east, north] = bbox;
    const [x, y] = [(east - west) / width, (north - south) / height];
    const box = [west + i * x, north - (j + 1) * y, west + (i + 1) * x, north - j * y] as const;
    const near = await this.#drawnIn(request, box, CLICK_TOLERANCE, signal);
    return this.#painter.idsAt(near, request, pixel);
  }

  /** What is in a box of a map, or reaches into it, and up to `more` pixels of the page from it. */
  async #drawnIn(
    request: DrawingView,
    bbox: BoundingBox,
    more: number,
    signal: AbortSignal,
  ): Promise<readonly DrawnReport<AixmReport>[]> {
    const margin = (this.#painter.reach() + more) * resolutionOf(request);
    const box = toDegrees(projectionOf(request.crs), bbox, margin);
    const drawn = await this.#reports.drawnIn(box, signal);
    // A role changes how a report looks, but not what it says, and then the store keeps the first one.
    return drawn.map(({ wkb, report }) => ({
      wkb,
      report: this.#made.get(report.id)?.report ?? report,
    }));
  }
}
