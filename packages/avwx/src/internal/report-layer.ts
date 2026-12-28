import type { BoundingBox, FeatureEdit, FeatureField } from "@map-worker/core/plugin";
import { MemoryStore } from "@map-worker/features/store";

import type { Report } from "./report.js";

/** A report with its geometry as the store has it. */
export interface DrawnReport {
  readonly wkb: Uint8Array;
  readonly report: Report;
}

const isSame = (a: Report, b: Report): boolean =>
  a === b ||
  JSON.stringify([a.properties, a.geometry]) === JSON.stringify([b.properties, b.geometry]);

/** The reports of one layer, which are replaced by those of the next file. */
export class ReportLayer {
  readonly name: string;
  readonly store: MemoryStore;
  #reports: ReadonlyMap<string, Report> = new Map();

  constructor(name: string, fields: readonly FeatureField[]) {
    this.name = name;
    this.store = new MemoryStore([{ name, fields, features: [] }]);
  }

  get size(): number {
    return this.#reports.size;
  }

  get reports(): Iterable<Report> {
    return this.#reports.values();
  }

  /** When the next report is over. */
  get nextEnd(): number | undefined {
    const ends = [...this.#reports.values()].flatMap(({ endsAt }) => endsAt ?? []);
    return ends.length === 0 ? undefined : Math.min(...ends);
  }

  /** Has `reports` from now on, without those that are over. Gives the boxes in which it is different. */
  async replace(reports: readonly Report[], now: number): Promise<readonly BoundingBox[]> {
    return this.#change(
      new Map(
        reports
          .filter(({ endsAt = Infinity }) => endsAt > now)
          .map((report) => {
            const before = this.#reports.get(report.id);
            return [report.id, before && isSame(before, report) ? before : report];
          }),
      ),
    );
  }

  /** Takes away what is over. Gives the boxes in which it was. */
  async removeOver(now: number): Promise<readonly BoundingBox[]> {
    return this.replace([...this.#reports.values()], now);
  }

  /** The reports in a box in degrees, the lowest first. */
  async drawnIn(box: BoundingBox, signal: AbortSignal): Promise<readonly DrawnReport[]> {
    const [shapes = []] = await this.store.shapes(this.name, [box], signal);
    return shapes.flatMap(({ id, wkb }) => {
      const report = this.#reports.get(id);
      return report === undefined ? [] : [{ wkb, report }];
    });
  }

  async #change(next: ReadonlyMap<string, Report>): Promise<readonly BoundingBox[]> {
    const before = this.#reports;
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
      return [];
    }
    // The store changes before it gives its promise, so the two are never different for others.
    const answer = this.store.edit(edits);
    this.#reports = next;
    try {
      return (await answer).changed.map(({ bbox }) => bbox);
    } catch (error) {
      this.#reports = before;
      throw error;
    }
  }
}
