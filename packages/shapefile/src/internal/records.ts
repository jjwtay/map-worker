/** The records of an open shapefile as features, for WFS: by box, number and condition, in pages. */
import type {
  BoundingBox,
  FeatureDescription,
  FeatureGeometry,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  FeatureValue,
  MapFeature,
} from "@map-worker/core/plugin";
import { overlaps } from "@map-worker/toolkit/drawing";
import { Pace } from "@map-worker/toolkit/loading";
import { PROPERTY_FILTERS } from "@map-worker/toolkit/store";
import { toFeature } from "@shapefile-ts/geojson";
import type { Attributes, OpenShapefile, ShpRecord } from "@shapefile-ts/parser";

import { Fittings } from "./fitting.js";
import { prepare } from "./prepare.js";
import { compareValues, fieldsOf, valueOf } from "./record-fields.js";
import type { ShapeSource } from "./shape-source.js";

/** What the records are read from. */
export interface RecordFiles {
  readonly file: OpenShapefile;
  /** The table alone, when there is one that can be read. */
  readonly table: OpenShapefile | undefined;
  /** The shapes for drawing. What is in memory of them is not read again. */
  readonly source: ShapeSource;
  /** Makes a box in degrees one of the file. Nothing when the file has nothing there. */
  readonly toFile?: ((box: BoundingBox) => BoundingBox | undefined) | undefined;
  /** Whether the shapes are from another system, as for {@link prepare}. */
  readonly isConverted?: boolean | undefined;
}

/**
 * The rows that are read at once, at most and at least. It begins with few, since a page can be full
 * soon, and takes twice as many each time, since each request to a server far away takes its time.
 */
const [MOST_ROWS, LEAST_ROWS] = [1024, 16];
/** What is known about a row. Only reading it tells whether it is deleted. */
const [UNKNOWN, THERE, DELETED] = [0, 1, 2];

type Rows = ReadonlyMap<number, Attributes>;

function isGeometry(geometry: { readonly type: string } | null): geometry is FeatureGeometry {
  return geometry !== null && geometry.type !== "GeometryCollection";
}

function numberOf(id: string): number {
  // Others, such as "01" and "1.0", are no ids that this has given.
  return /^[1-9]\d*$/.test(id) ? Number(id) : 0;
}

export class Records {
  readonly description: FeatureDescription;
  readonly #files: RecordFiles;
  readonly #count: number;
  /** What is known of each row, so that the next page does not read those before it again. */
  readonly #rows: Uint8Array;
  readonly #fittings: Fittings;

  constructor(files: RecordFiles) {
    const { file, table } = files;
    this.#files = files;
    this.#count = Math.max(file.count, table?.count ?? 0);
    this.#rows = new Uint8Array(this.#count + 1);
    // Rows that are not there cannot be deleted.
    this.#rows.fill(THERE, (table?.count ?? 0) + 1);
    const { type } = file;
    const geometryType =
      type === "point" ? "Point" : type === "multipoint" ? "MultiPoint" : undefined;
    const fields = fieldsOf(table?.fields ?? []);
    this.#fittings = new Fittings(fields, this.#count);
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
    const attributes = names.length === 0 ? rows : await this.#read(numbers, rows, signal);
    const shapes = geometry ? await this.#geometries(numbers, signal) : undefined;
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
  ): Promise<{ readonly numbers: readonly number[]; readonly more: boolean; readonly rows: Rows }> {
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
  ): Promise<{ readonly numbers: readonly number[]; readonly more: boolean; readonly rows: Rows }> {
    const all: { readonly number: number; readonly keys: readonly FeatureValue[] }[] = [];
    for await (const { there, read } of this.#fitting(selection, Infinity, signal)) {
      const rows = await this.#read(there, read, signal);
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
    for await (const list of this.#lists(selection, needed, signal)) {
      const isThere = (number: number): boolean => this.#rows[number] !== DELETED;
      const unknown = list.filter(
        (number) =>
          this.#rows[number] === UNKNOWN || (isThere(number) && fitting?.isKnown(number) === false),
      );
      const read = await this.#read(unknown, new Map(), signal);
      if (fitting !== undefined) {
        for (const number of unknown) {
          fitting.learn(number, read.get(number) ?? {});
        }
      }
      const there = list.filter((number) => isThere(number) && (fitting?.fits(number) ?? true));
      yield { there, read };
    }
  }

  /** The rows with some numbers, but for those that are there already. */
  async #read(numbers: readonly number[], rows: Rows, signal: AbortSignal): Promise<Rows> {
    const { table } = this.#files;
    const missing = numbers.filter((number) => !rows.has(number) && number <= (table?.count ?? 0));
    if (table === undefined || missing.length === 0) {
      return rows;
    }
    const found = new Map(rows);
    const pace = new Pace(signal);
    for await (const { number, attributes } of table.records({ numbers: missing, signal })) {
      found.set(number, attributes);
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    for (const number of missing) {
      this.#rows[number] = found.has(number) ? THERE : DELETED;
    }
    return found;
  }

  async #geometries(
    numbers: readonly number[],
    signal: AbortSignal,
  ): Promise<ReadonlyMap<number, FeatureGeometry>> {
    const { file } = this.#files;
    const found = new Map<number, FeatureGeometry>();
    const pace = new Pace(signal);
    const withShape = numbers.filter((number) => number <= file.count);
    const records = file.records({ attributes: false, numbers: withShape, signal });
    for await (const { number, shape } of records) {
      const { geometry } = toFeature({ number, shape, attributes: {} });
      if (isGeometry(geometry)) {
        found.set(number, geometry);
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    return found;
  }

  /**
   * The numbers that fit, in the order of the file and in short lists. Some can be deleted, or not
   * meet the condition.
   *
   * @param needed - How many will be needed, when all of them are there.
   */
  async *#lists(
    { ids, bbox }: Pick<FeatureSelection, "ids" | "bbox">,
    needed: number,
    signal: AbortSignal,
  ): AsyncGenerator<readonly number[]> {
    let size = Math.min(MOST_ROWS, Math.max(LEAST_ROWS, needed));
    const pace = new Pace(signal);
    const asked =
      ids &&
      [...new Set(ids.map(numberOf))]
        .filter((number) => number > 0 && number <= this.#count)
        .toSorted((a, b) => a - b);
    let list: number[] = [];
    const numbers = bbox === undefined ? (asked ?? this.#all()) : this.#within(bbox, asked, signal);
    for await (const number of numbers) {
      list.push(number);
      if (list.length === size) {
        yield list;
        list = [];
        size = Math.min(MOST_ROWS, size * 2);
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    if (list.length > 0) {
      yield list;
    }
  }

  *#all(): Generator<number> {
    for (let number = 1; number <= this.#count; number += 1) {
      yield number;
    }
  }

  /** The records whose box touches one in degrees. */
  async *#within(
    box: BoundingBox,
    asked: readonly number[] | undefined,
    signal: AbortSignal,
  ): AsyncGenerator<number> {
    const { file, source, toFile, isConverted } = this.#files;
    const inMemory = source.inMemory(box);
    if (inMemory !== undefined) {
      const only = asked && new Set(asked);
      // A multipatch has several shapes with the same number.
      for (const number of new Set(inMemory.map((shape) => shape.number))) {
        if (only?.has(number) ?? true) {
          yield number;
        }
      }
      return;
    }
    const inFile = toFile === undefined ? box : toFile(box);
    const numbers = asked?.filter((number) => number <= file.count);
    if (inFile === undefined || numbers?.length === 0) {
      return;
    }
    const isNear = ({ number, shape }: ShpRecord): boolean =>
      shape !== null &&
      prepare(number, shape, isConverted).some((shown) => overlaps(shown.box, box));
    const records = file.records({
      attributes: false,
      box: inFile,
      signal,
      ...(numbers !== undefined && { numbers }),
    });
    for await (const record of records) {
      if (isNear(record)) {
        yield record.number;
      }
    }
  }
}
