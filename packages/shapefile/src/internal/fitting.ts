/** Which records meet a condition, as far as their rows were read. */
import type { FeatureField, FeatureFilter } from "@map-worker/core/plugin";
import { propertyTest } from "@map-worker/features/store";
import type { Attributes } from "@shapefile-ts/parser";

import { valueOf } from "./record-fields.js";

/** What is known about a record. */
const [UNKNOWN, FITS, FAILS] = [0, 1, 2];
/** Of how many conditions something is kept. Each has one byte for each record. */
const MOST = 8;

/** What is known of all records for one condition. */
export class Fitting {
  readonly #test: ReturnType<typeof propertyTest>;
  readonly #names: readonly string[];
  readonly #records: Uint8Array;

  /** @throws MapWorkerError when the condition is not possible. */
  constructor(filter: FeatureFilter, fields: readonly FeatureField[], count: number) {
    this.#test = propertyTest(filter, fields);
    this.#names = fields.map(({ name }) => name);
    this.#records = new Uint8Array(count + 1);
  }

  isKnown(number: number): boolean {
    return this.#records[number] !== UNKNOWN;
  }

  fits(number: number): boolean {
    return this.#records[number] === FITS;
  }

  /** Tests a record. One without a row has no attributes. */
  learn(number: number, attributes: Attributes): void {
    const properties = Object.fromEntries(
      this.#names.map((name) => [name, valueOf(attributes, name)]),
    );
    this.#records[number] = this.#test(properties) ? FITS : FAILS;
  }
}

/** Keeps what is known for the latest conditions, so that the next page does not begin again. */
export class Fittings {
  readonly #fields: readonly FeatureField[];
  readonly #count: number;
  /** By the text of the condition, since each question has another object. */
  readonly #latest = new Map<string, Fitting>();

  constructor(fields: readonly FeatureField[], count: number) {
    this.#fields = fields;
    this.#count = count;
  }

  /** @throws MapWorkerError when the condition is not possible. */
  of(filter: FeatureFilter): Fitting {
    const key = JSON.stringify(filter);
    const fitting = this.#latest.get(key) ?? new Fitting(filter, this.#fields, this.#count);
    // The one that was not used for longest is the first.
    this.#latest.delete(key);
    this.#latest.set(key, fitting);
    const [oldest] = this.#latest.keys();
    if (this.#latest.size > MOST && oldest !== undefined) {
      this.#latest.delete(oldest);
    }
    return fitting;
  }
}
