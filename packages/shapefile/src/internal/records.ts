/** The records of an open shapefile as features, for WFS: by box, number and condition, in pages. */
import type {
  FeatureDescription,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  FeatureValue,
  MapFeature,
} from "@map-worker/core/plugin";
import { PROPERTY_FILTERS } from "@map-worker/toolkit/store";
import type { Attributes } from "@shapefile-ts/parser";

import { Fittings } from "./fitting.js";
import { compareValues, fieldsOf, valueOf } from "./record-fields.js";
import { geometriesOf } from "./record-geometries.js";
import { RecordRows, type Rows } from "./record-rows.js";
import { countOf, numbersOf, type RecordFiles } from "./record-search.js";

/** The records of a page, with the rows that were read to find them. */
interface Page {
  readonly numbers: readonly number[];
  readonly more: boolean;
  readonly rows: Rows;
}

export class Records {
  readonly description: FeatureDescription;
  readonly #files: RecordFiles;
  readonly #rows: RecordRows;
  readonly #fittings: Fittings;

  constructor(files: RecordFiles) {
    const { file, table } = files;
    this.#files = files;
    const count = countOf(files);
    this.#rows = new RecordRows(table, count);
    const { type } = file;
    const geometryType =
      type === "point" ? "Point" : type === "multipoint" ? "MultiPoint" : undefined;
    const fields = fieldsOf(table?.fields ?? []);
    this.#fittings = new Fittings(fields, count);
    this.description = {
      fields,
      ...(geometryType !== undefined && { geometryType }),
      filters: fields.length === 0 ? [] : PROPERTY_FILTERS,
    };
  }

  /** Gives a page of the records, in the order of the file when there is no other one. */
  async query(query: FeatureQuery, signal: AbortSignal): Promise<FeaturePage> {
    const { geometry = true, fields, sortBy = [] } = query;
    const names = fields ?? this.description.fields.map(({ name }) => name);
    const found =
      sortBy.length === 0
        ? await this.#page(query, signal)
        : await this.#sortedPage(query, sortBy, signal);
    const { numbers, more, rows } = found;
    const attributes = names.length === 0 ? rows : await this.#rows.read(numbers, rows, signal);
    const shapes = geometry ? await geometriesOf(this.#files.file, numbers, signal) : undefined;
    const features = numbers.map((number): MapFeature => {
      const row = attributes.get(number) ?? {};
      return {
        id: String(number),
        geometry: shapes?.get(number) ?? null,
        properties: Object.fromEntries(names.map((name) => [name, valueOf(row, name)])),
      };
    });
    return { features, more };
  }

  async count(selection: FeatureSelection, signal: AbortSignal): Promise<number> {
    let count = 0;
    for await (const { there } of this.#fitting(selection, Infinity, signal)) {
      count += there.length;
    }
    return count;
  }

  /** The numbers of the records of a page. */
  async #page(
    { offset = 0, limit, ...selection }: FeatureQuery,
    signal: AbortSignal,
  ): Promise<Page> {
    const numbers: number[] = [];
    const rows = new Map<number, Attributes>();
    let before = 0;
    for await (const { there, read } of this.#fitting(selection, offset + limit + 1, signal)) {
      const own = there.slice(Math.max(0, offset - before));
      before += there.length;
      for (const number of own) {
        if (numbers.length === limit) {
          return { numbers, more: true, rows };
        }
        numbers.push(number);
        const row = read.get(number);
        if (row !== undefined) {
          rows.set(number, row);
        }
      }
    }
    return { numbers, more: false, rows };
  }

  /** The same in another order, for which the fields of all records have to be read. */
  async #sortedPage(
    { offset = 0, limit, ...selection }: FeatureQuery,
    sortBy: NonNullable<FeatureQuery["sortBy"]>,
    signal: AbortSignal,
  ): Promise<Page> {
    const all: { readonly number: number; readonly keys: readonly FeatureValue[] }[] = [];
    for await (const { there, read } of this.#fitting(selection, Infinity, signal)) {
      const rows = await this.#rows.read(there, read, signal);
      for (const number of there) {
        const row = rows.get(number) ?? {};
        all.push({ number, keys: sortBy.map(({ field }) => valueOf(row, field)) });
      }
    }
    const signs = sortBy.map(({ descending = false }) => (descending ? -1 : 1));
    all.sort((a, b) => {
      for (const [index, sign] of signs.entries()) {
        const order = compareValues(a.keys[index] ?? null, b.keys[index] ?? null);
        if (order !== 0) {
          return sign * order;
        }
      }
      return a.number - b.number;
    });
    return {
      numbers: all.slice(offset, offset + limit).map(({ number }) => number),
      more: all.length > offset + limit,
      rows: new Map(),
    };
  }

  /**
   * The records that fit, in lists, with the rows that had to be read to know that.
   *
   * @param needed - How many will be needed.
   */
  async *#fitting(
    selection: Omit<FeatureSelection, "layer">,
    needed: number,
    signal: AbortSignal,
  ): AsyncGenerator<{ readonly there: readonly number[]; readonly read: Rows }> {
    const { filter } = selection;
    const fitting = filter && this.#fittings.of(filter);
    const rows = this.#rows;
    for await (const list of numbersOf(this.#files, selection, needed, signal)) {
      const unknown = list.filter(
        (number) =>
          rows.isThere(number) === undefined ||
          (rows.isThere(number) === true && fitting?.isKnown(number) === false),
      );
      const read = await rows.read(unknown, new Map(), signal);
      if (fitting !== undefined) {
        for (const number of unknown) {
          fitting.learn(number, read.get(number) ?? {});
        }
      }
      const there = list.filter(
        (number) => rows.isThere(number) !== false && (fitting?.fits(number) ?? true),
      );
      yield { there, read };
    }
  }
}
