/** One layer of the memory store. */
import {
  type BoundingBox,
  type FeatureEdit,
  type FeatureField,
  type FeatureFilter,
  type FeatureGeometry,
  type FeatureQuery,
  type FeatureSelection,
  type FeatureValue,
  type MapFeature,
  MapWorkerError,
} from "@map-worker/core/plugin";

import type { Shape, StoreLayer } from "../store-types.js";
import type { SavedLayer } from "./database.js";
import { BoxIndex, overlaps } from "./box-index.js";
import { type Condition, conditionOf, smallest } from "./filter.js";
import { invalidFeature } from "./invalid-feature.js";
import { Pace } from "./pace.js";
import { comparable, problemOf } from "./values.js";
import { readWkb, writeWkb } from "./wkb.js";

type Properties = Readonly<Record<string, FeatureValue>>;

/** What all features fulfill. */
const ALL: Condition = { test: () => true, isSpatial: false };
/** After how many features to look at the time. */
const CHUNK = 8;

/** A feature as it is kept. It is never changed, only replaced. */
export interface Row {
  readonly id: string;
  /** Its place in the drawing. */
  readonly order: number;
  readonly wkb: Uint8Array | undefined;
  readonly properties: Properties;
}

interface Placed extends Row {
  readonly wkb: Uint8Array;
  readonly box: BoundingBox;
}

function isPlaced(row: Row): row is Placed {
  return "box" in row;
}

/** One change of the rows. Swapped, it undoes itself. */
export interface Change {
  readonly before: Row | undefined;
  readonly after: Row | undefined;
}

/** The box of a row that has a geometry with positions. */
export function boxOf(row: Row | undefined): BoundingBox | undefined {
  return row !== undefined && isPlaced(row) ? row.box : undefined;
}

export class MemoryLayer {
  readonly name: string;
  #fields: readonly FeatureField[];
  readonly #rows = new Map<string, Row>();
  readonly #index = new BoxIndex<Placed>();
  #nextOrder = 0;
  #nextId: number;

  private constructor({ name, fields, nextId }: SavedLayer) {
    this.name = name;
    this.#fields = fields;
    this.#nextId = nextId;
  }

  /** A layer with new features. */
  static of({ name, fields, features }: StoreLayer): MemoryLayer {
    const layer = new MemoryLayer({ name, fields, nextId: 1 });
    for (const feature of features) {
      layer.apply(layer.#insert(feature));
    }
    return layer;
  }

  /** A layer with the rows of one that there was before, whose fields can have been others. */
  static restored(saved: SavedLayer, rows: readonly Row[]): MemoryLayer {
    const layer = new MemoryLayer(saved);
    for (const row of rows) {
      const after = { ...row, properties: layer.#checked(row.id, row.properties) };
      layer.apply({ before: undefined, after });
      layer.#nextOrder = Math.max(layer.#nextOrder, row.order + 1);
    }
    return layer;
  }

  get fields(): readonly FeatureField[] {
    return this.#fields;
  }

  /** Adds all of the fields, or none and throws. The rows are not changed, so they lack them. */
  addFields(fields: readonly FeatureField[]): void {
    const names = new Set(this.#fields.map(({ name }) => name));
    for (const { name, required = false } of fields) {
      if (names.has(name)) {
        throw new TypeError(`The field "${name}" is there already`);
      }
      if (required) {
        throw new TypeError(`The field "${name}" is new, so it cannot be required`);
      }
      names.add(name);
    }
    this.#fields = [...this.#fields, ...fields];
  }

  /** The number for the next feature without an id. */
  get nextId(): number {
    return this.#nextId;
  }

  rows(): readonly Row[] {
    return [...this.#rows.values()];
  }

  /** Makes the change of an edit, without applying it. */
  changeOf(edit: FeatureEdit): Change {
    if (edit.type === "insert") {
      return this.#insert(edit.feature);
    }
    const before = this.#rows.get(edit.id);
    if (before === undefined) {
      const message = `"${this.name}" has no feature "${edit.id}"`;
      throw new MapWorkerError("FeatureNotFound", message, this.name);
    }
    if (edit.type === "delete") {
      return { before, after: undefined };
    }
    const { id, order } = before;
    const properties = this.#checked(id, { ...before.properties, ...edit.properties });
    const after =
      edit.geometry === undefined
        ? { ...before, properties }
        : { id, order, properties, ...this.#written(id, edit.geometry) };
    return { before, after };
  }

  apply({ before, after }: Change): void {
    if (before !== undefined) {
      this.#rows.delete(before.id);
      if (isPlaced(before)) {
        this.#index.delete(before);
      }
    }
    if (after !== undefined) {
      this.#rows.set(after.id, after);
      if (isPlaced(after)) {
        this.#index.add(after);
      }
    }
  }

  /** What there is to draw in some boxes, the lowest first. */
  async shapes(
    boxes: readonly BoundingBox[],
    filters: readonly (FeatureFilter | undefined)[] | undefined,
    signal: AbortSignal,
  ): Promise<readonly (readonly Shape[])[]> {
    const pace = new Pace(signal);
    const found = boxes.map((box) => this.#index.search(box).toSorted((a, b) => a.order - b.order));
    if (filters === undefined) {
      return found;
    }
    const conditions = filters.map((filter) =>
      filter === undefined ? ALL : conditionOf(filter, this.fields),
    );
    const isSpatial = conditions.some((condition) => condition.isSpatial);
    const answer: (readonly Shape[])[] = [];
    for (const rows of found) {
      const shapes: Shape[] = [];
      for (const [index, row] of rows.entries()) {
        if (isSpatial && index % CHUNK === 0 && pace.isDue) {
          await pace.pause();
        }
        const rule = conditions.findIndex(({ test }) => test(row) === true);
        if (rule !== -1) {
          shapes.push({ id: row.id, wkb: row.wkb, rule });
        }
      }
      answer.push(shapes);
    }
    return answer;
  }

  /** The rows that fit, as they were when this was called. */
  async select(
    { ids, bbox, filter }: FeatureSelection,
    signal: AbortSignal,
  ): Promise<readonly Row[]> {
    const pace = new Pace(signal);
    const condition = filter === undefined ? ALL : conditionOf(filter, this.fields);
    const box = smallest([bbox, condition.box]);
    const rows =
      ids !== undefined
        ? [...new Set(ids)].map((id) => this.#rows.get(id)).filter((row) => row !== undefined)
        : box !== undefined
          ? this.#index.search(box)
          : [...this.#rows.values()];
    const inBox =
      bbox === undefined || (ids === undefined && box === bbox)
        ? rows
        : rows.filter((row) => isPlaced(row) && overlaps(row.box, bbox));
    if (condition === ALL) {
      return inBox;
    }
    if (!condition.isSpatial) {
      return inBox.filter((row) => condition.test(row) === true);
    }
    const found: Row[] = [];
    for (const [index, row] of inBox.entries()) {
      if (index % CHUNK === 0 && pace.isDue) {
        await pace.pause();
      }
      if (condition.test(row) === true) {
        found.push(row);
      }
    }
    return found;
  }

  /** As Postgres does, `null` is taken as larger than all others. */
  sort(rows: readonly Row[], sortBy: FeatureQuery["sortBy"] = []): readonly Row[] {
    const keys = sortBy.map(({ field, descending = false }) => {
      const type = this.fields.find(({ name }) => name === field)?.type ?? "string";
      return { field, type, sign: descending ? -1 : 1 };
    });
    return rows.toSorted((a, b) => {
      for (const { field, type, sign } of keys) {
        const [x, y] = [a, b].map(({ properties }) => comparable(properties[field] ?? null, type));
        if (x !== y) {
          return sign * (y === undefined || (x !== undefined && x < y) ? -1 : 1);
        }
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }

  read(row: Row, { fields, geometry = true }: FeatureQuery): MapFeature {
    const names = fields ?? this.#fields.map(({ name }) => name);
    const { id, wkb, properties } = row;
    return {
      id,
      geometry: geometry && wkb !== undefined ? readWkb(wkb) : null,
      properties: Object.fromEntries(names.map((name) => [name, properties[name] ?? null])),
    };
  }

  #insert({ id, geometry, properties }: Omit<MapFeature, "id"> & { readonly id?: string }): Change {
    const own = id ?? this.#newId();
    if (this.#rows.has(own)) {
      throw invalidFeature(this.name, own, "is there already");
    }
    const number = Number(own);
    if (Number.isSafeInteger(number + 1)) {
      this.#nextId = Math.max(this.#nextId, number + 1);
    }
    const order = this.#nextOrder;
    this.#nextOrder += 1;
    const after = {
      id: own,
      order,
      properties: this.#checked(own, properties),
      ...this.#written(own, geometry),
    };
    return { before: undefined, after };
  }

  /** A number above all that were ids, also those of features that are deleted by now. */
  #newId(): string {
    return `${this.#nextId}`;
  }

  /** The properties, with `null` for those that are not there. */
  #checked(id: string, properties: Properties): Properties {
    return Object.fromEntries(
      this.fields.map((field) => {
        const value = properties[field.name] ?? null;
        const problem = problemOf(value, field);
        if (problem !== undefined) {
          throw invalidFeature(this.name, id, problem);
        }
        return [field.name, value];
      }),
    );
  }

  #written(
    id: string,
    geometry: FeatureGeometry | null,
  ): Pick<Row, "wkb"> & { readonly box?: BoundingBox } {
    if (geometry === null) {
      return { wkb: undefined };
    }
    try {
      const { wkb, box } = writeWkb(geometry);
      return { wkb, ...(box !== undefined && { box }) };
    } catch (error) {
      throw error instanceof TypeError ? invalidFeature(this.name, id, error.message) : error;
    }
  }
}
