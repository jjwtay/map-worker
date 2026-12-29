/** Finds out which rule each record fits. For that, it reads their attributes from the table. */
import { type FeatureField, type FeatureFilter, yieldToMessages } from "@map-worker/core/plugin";
import type { FeatureRule } from "@map-worker/toolkit";
import { Pace } from "@map-worker/toolkit/loading";
import { propertyTest } from "@map-worker/toolkit/store";
import type { Attributes, OpenShapefile } from "@shapefile-ts/parser";

import { valueOf } from "./record-fields.js";

/** Gives the place of the rule for a record, or nothing when it is not drawn. */
export type RuleOf = (number: number) => number | undefined;
/** The filters of the rules at a scale, in their order. */
export type Filters = readonly (FeatureFilter | undefined)[];

/** An image that waits for some rows. */
interface Waiting {
  readonly numbers: readonly number[];
  readonly signal: AbortSignal;
  readonly done: () => void;
  readonly failed: (reason: unknown) => void;
}

/** What is known of a record, in its first bits. The others say which filters it fits. */
const [KNOWN, THERE, FIRST_FILTER] = [0, 1, 2];

const first: RuleOf = () => 0;

export class RuleChoice {
  readonly #table: OpenShapefile | undefined;
  readonly #fields: readonly FeatureField[];
  readonly #tests: ReadonlyMap<FeatureFilter, ReturnType<typeof propertyTest>>;
  /** The names of all fields, since a filter can have others in it. */
  readonly #names: readonly string[];
  /** The bits of all records, one after the other. So it is small, and no row is read twice. */
  readonly #bits: Uint8Array;
  /** How many bytes a record has. */
  readonly #size: number;
  #waiting: readonly Waiting[] = [];
  #isReading = false;

  /**
   * @param count - How many records there are. Some can be without a row.
   * @throws MapWorkerError when a filter is not possible.
   */
  constructor(
    rules: readonly FeatureRule[],
    table: OpenShapefile | undefined,
    fields: readonly FeatureField[],
    count: number,
  ) {
    this.#table = table;
    this.#fields = fields;
    const filters = rules.map(({ filter }) => filter).filter((filter) => filter !== undefined);
    this.#tests = new Map(filters.map((filter) => [filter, propertyTest(filter, fields)]));
    this.#names = this.#fields.map(({ name }) => name);
    this.#size = Math.ceil((FIRST_FILTER + this.#tests.size) / 8);
    this.#bits = new Uint8Array(this.#tests.size === 0 ? 0 : (count + 1) * this.#size);
  }

  /** @param filters - Those of the rules at the scale. Without them, there are no rules. */
  async of(
    numbers: readonly number[],
    filters: Filters | undefined,
    signal: AbortSignal,
  ): Promise<RuleOf> {
    const all = [...this.#tests.keys()];
    const bits = filters?.map((filter) => {
      if (filter !== undefined && !this.#tests.has(filter)) {
        // An image that began before is outdated, and must not be drawn with other rules.
        throw new Error("The styles have changed");
      }
      return filter === undefined ? THERE : FIRST_FILTER + all.indexOf(filter);
    });
    // A first rule without a filter is for all, so nothing has to be read.
    if (bits === undefined || bits[0] === THERE) {
      return first;
    }
    if (numbers.some((number) => !this.#has(number, KNOWN))) {
      await this.#know(numbers, signal);
    }
    return (number) => {
      const rule = this.#has(number, THERE) ? bits.findIndex((bit) => this.#has(number, bit)) : -1;
      return rule === -1 ? undefined : rule;
    };
  }

  #has(number: number, bit: number): boolean {
    return (((this.#bits[number * this.#size + (bit >> 3)] ?? 0) >> (bit & 7)) & 1) === 1;
  }

  #set(number: number, bit: number): void {
    const at = number * this.#size + (bit >> 3);
    this.#bits[at] = (this.#bits[at] ?? 0) | (1 << (bit & 7));
  }

  /** Waits until all of the records are known. */
  async #know(numbers: readonly number[], signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    let onAbort: (() => void) | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const image: Waiting = { numbers, signal, done: resolve, failed: reject };
        this.#waiting = [...this.#waiting, image];
        onAbort = () => {
          this.#waiting = this.#waiting.filter((one) => one !== image);
          reject(signal.reason);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        if (!this.#isReading) {
          void this.#readAll();
        }
      });
    } finally {
      if (onAbort !== undefined) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }

  /** Reads for all images that wait, together. The images of a map have many records in common. */
  async #readAll(): Promise<void> {
    this.#isReading = true;
    while (this.#waiting.length > 0) {
      // The other images of the same map are in the messages that are waiting.
      await yieldToMessages();
      const images = this.#waiting;
      this.#waiting = [];
      await this.#readFor(images);
    }
    this.#isReading = false;
  }

  async #readFor(images: readonly Waiting[]): Promise<void> {
    const own = new AbortController();
    const onAbort = (): void => {
      if (images.every(({ signal }) => signal.aborted)) {
        own.abort(images[0]?.signal.reason);
      }
    };
    for (const { signal } of images) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    try {
      const unknown = new Set(images.flatMap(({ numbers }) => numbers));
      await this.#read(
        [...unknown].filter((number) => !this.#has(number, KNOWN)).toSorted((a, b) => a - b),
        own.signal,
      );
      for (const { done } of images) {
        done();
      }
    } catch (error) {
      for (const { failed } of images) {
        failed(error);
      }
    } finally {
      for (const { signal } of images) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }

  async #read(numbers: readonly number[], signal: AbortSignal): Promise<void> {
    const count = this.#table?.count ?? 0;
    const pace = new Pace(signal);
    const rows = this.#table?.records({
      numbers: numbers.filter((number) => number <= count),
      signal,
    });
    for await (const { number, attributes } of rows ?? []) {
      this.#test(number, attributes);
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    for (const number of numbers) {
      if (number > count) {
        this.#test(number, {});
      }
      // Without a row by now, it is deleted.
      this.#set(number, KNOWN);
    }
  }

  #test(number: number, attributes: Attributes): void {
    const properties = Object.fromEntries(
      this.#names.map((name) => [name, valueOf(attributes, name)]),
    );
    this.#set(number, THERE);
    let bit = FIRST_FILTER;
    for (const test of this.#tests.values()) {
      if (test(properties)) {
        this.#set(number, bit);
      }
      bit += 1;
    }
    this.#set(number, KNOWN);
  }
}
