/** One layer: some types of features, and how they look. */
import type { ChartRole } from "@aixm-ts/symbols";
import type { LegendEntry, LegendRequest, PlacedLabel } from "@map-worker/core/plugin";
import type { DrawingView, Pixel } from "@map-worker/toolkit/drawing";
import { drawReports, ReportLayer, reportsAt, type ReportsToDraw } from "@map-worker/toolkit/live";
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
    return drawReports(this.#drawn, request, signal);
  }

  /** The texts of an image as data. */
  labels(request: DrawingView): readonly PlacedLabel[] {
    return this.#painter.labels?.(request) ?? [];
  }

  /** The ids of the features at a pixel, the topmost first. */
  async idsAt(request: DrawingView, pixel: Pixel, signal: AbortSignal): Promise<readonly string[]> {
    return reportsAt(this.#drawn, request, pixel, signal);
  }

  /**
   * What there is to draw. A role changes how a report looks, but not what it says, and then the store
   * keeps the first one.
   */
  get #drawn(): ReportsToDraw<AixmReport> {
    const drawnIn: ReportsToDraw<AixmReport>["reports"]["drawnIn"] = async (box, signal) =>
      (await this.#reports.drawnIn(box, signal)).map(({ wkb, report }) => ({
        wkb,
        report: this.#made.get(report.id)?.report ?? report,
      }));
    return { reports: { drawnIn }, painter: this.#painter };
  }
}
