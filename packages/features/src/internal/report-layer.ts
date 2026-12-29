import type { BoundingBox, FeatureEdit, FeatureField } from "@map-worker/core/plugin";

import type { DrawnReport, Report } from "../live-types.js";
import { MemoryStore } from "./memory-store.js";

const isSame = (a: Report, b: Report): boolean =>
  a === b ||
  JSON.stringify([a.properties, a.geometry]) === JSON.stringify([b.properties, b.geometry]);

/**
 * The reports of one layer, which the next list replaces. It shows each one from its begin to its end,
 * when `update` is called at `nextChange`.
 */
export class ReportLayer<R extends Report> {
  /** The name of the layer. */
  readonly name: string;
  /** The reports that are shown, for protocols. */
  readonly store: MemoryStore;
  /** Also those that are shown later, which can be there as they are now as well. */
  #all: ReadonlyMap<string, R> = new Map();
  #shown: ReadonlyMap<string, R> = new Map();

  constructor(name: string, fields: readonly FeatureField[]) {
    this.name = name;
    this.store = new MemoryStore([{ name, fields, features: [] }]);
  }

  /** How many are shown. */
  get size(): number {
    return this.#shown.size;
  }

  /** Those that are shown. */
  get reports(): Iterable<R> {
    return this.#shown.values();
  }

  /** When the next report begins or is over, in milliseconds. */
  get nextChange(): number | undefined {
    const times = [...this.#all.values()].flatMap(
      (report) => (this.#shown.get(report.id) === report ? report.endsAt : report.startsAt) ?? [],
    );
    return times.length === 0 ? undefined : Math.min(...times);
  }

  /** Has `reports` from now on, without those that are over. Says whether others are shown. */
  async replace(reports: readonly R[], now: number): Promise<boolean> {
    this.#all = new Map(
      reports
        .filter(({ endsAt = Infinity }) => endsAt > now)
        .map((report) => {
          const key = `${report.id} ${report.startsAt ?? ""}`;
          const before = this.#all.get(key) ?? this.#shown.get(report.id);
          return [key, before && isSame(before, report) ? before : report];
        }),
    );
    return this.#show(
      new Map(
        [...this.#all.values()]
          .filter(({ startsAt = -Infinity }) => startsAt <= now)
          .map((report) => [report.id, report]),
      ),
    );
  }

  /** Shows what begins, and takes away what is over. Says whether others are shown. */
  async update(now: number): Promise<boolean> {
    return this.replace([...this.#all.values()], now);
  }

  /** The reports in a box in degrees, the lowest first. */
  async drawnIn(box: BoundingBox, signal: AbortSignal): Promise<readonly DrawnReport<R>[]> {
    const [shapes = []] = await this.store.shapes(this.name, [box], signal);
    return shapes.flatMap(({ id, wkb }) => {
      const report = this.#shown.get(id);
      return report === undefined ? [] : [{ wkb, report }];
    });
  }

  async #show(next: ReadonlyMap<string, R>): Promise<boolean> {
    const before = this.#shown;
    const layer = this.name;
    const edits: readonly FeatureEdit[] = [
      ...[...before.values()]
        .filter((report) => next.get(report.id) !== report)
        .map(({ id }) => ({ type: "delete", layer, id }) as const),
      ...[...next.values()]
        .filter((report) => before.get(report.id) !== report)
        .map(({ id, geometry, properties }) => {
          const feature = { id, geometry, properties };
          return { type: "insert", layer, feature } as const;
        }),
    ];
    if (edits.length === 0) {
      return false;
    }
    // The store changes before it gives its promise, so the two are never different for others.
    const answer = this.store.edit(edits);
    this.#shown = next;
    try {
      await answer;
      return true;
    } catch (error) {
      this.#shown = before;
      throw error;
    }
  }
}
