/** One shapefile: opens it, and gives its shapes and the attributes of its records. */
import type { BoundingBox, FeatureDescription } from "@map-worker/core/plugin";
import type { NamedStyle } from "@map-worker/toolkit";
import type { SymbolKind } from "@map-worker/toolkit/drawing";
import type { Attributes } from "@shapefile-ts/parser";

import type { ShapefileData, ShapefileStatus } from "../types.js";
import { checkFields } from "./check-fields.js";
import { findFiles } from "./files.js";
import { type FileDetails, openFile, type OpenedFile, type Shared } from "./open-file.js";
import type { Prepared } from "./prepare.js";
import type { Records } from "./records.js";
import { FileChanged } from "./remote-file.js";
import { type Filters, RuleChoice } from "./rule-choice.js";

/** A file that has changed is opened again, but not more often than this, in milliseconds. */
const LEAST_BETWEEN = 10_000;

export type FileStatus = ShapefileStatus | { readonly type: "waiting" };

/** A shape to draw, and the place of its rule among those of the scale. */
export interface Ruled {
  readonly shape: Prepared;
  readonly rule: number;
}

interface Opened extends OpenedFile {
  readonly rules: RuleChoice;
}

export class LoadedFile {
  readonly #data: ShapefileData;
  #details: FileDetails;
  readonly #shared: Shared;
  readonly #onChange: (isNew: boolean) => void;
  readonly #stop = new AbortController();
  #opened: Opened | undefined;
  #opening: Promise<void> | undefined;
  #openedAt = -Infinity;
  #status: FileStatus = { type: "waiting" };
  #read = 0;

  /**
   * @param onChange - Is called when the status is another one. `isNew` says whether the shapes are
   * other ones than before, too.
   */
  constructor(
    data: ShapefileData,
    details: FileDetails,
    shared: Shared,
    onChange: (isNew: boolean) => void,
  ) {
    this.#data = data;
    this.#details = details;
    this.#shared = shared;
    this.#onChange = onChange;
  }

  get status(): FileStatus {
    const opened = this.#opened;
    if (this.#status.type !== "loaded" || opened === undefined) {
      return this.#status;
    }
    // It is read further, so these numbers change.
    return {
      ...this.#status,
      problems: opened.problems.count,
      read: this.#read,
      warnings: opened.warnings(),
    };
  }

  get isLoaded(): boolean {
    return this.#opened !== undefined;
  }

  /** Begins to load it, unless it has begun. */
  start(): void {
    if (this.#status.type === "waiting") {
      void this.#open(false);
    }
  }

  /** Stops all that is being read. */
  stop(): void {
    this.#stop.abort();
    this.#opened?.source.dispose();
  }

  /**
   * The shapes that touch a box in degrees and fit a rule. There are none before it is loaded.
   *
   * @param filters - Those of the rules at the scale of the image, if the layer has any.
   */
  async near(
    box: BoundingBox,
    signal: AbortSignal,
    { filters, isAhead = false }: { readonly filters?: Filters; readonly isAhead?: boolean } = {},
  ): Promise<readonly Ruled[]> {
    const found = await this.#use(async ({ source, rules }) => {
      const shapes = await source.near(box, signal, isAhead);
      const ruleOf = await rules.of(
        shapes.map(({ number }) => number),
        filters,
        signal,
      );
      return shapes.flatMap((shape): readonly Ruled[] => {
        const rule = ruleOf(shape.number);
        return rule === undefined ? [] : [{ shape, rule }];
      });
    });
    return found ?? [];
  }

  /** The attributes of a record. Nothing for one that is deleted. */
  async attributes(number: number, signal: AbortSignal): Promise<Attributes | undefined> {
    return this.#use(async ({ table }) => {
      if (table === undefined || number > table.count) {
        return {};
      }
      return (await table.record(number, { signal }))?.attributes;
    });
  }

  /** What WFS can ask for. Nothing before it is loaded. */
  get description(): FeatureDescription | undefined {
    return this.#opened?.records.description;
  }

  /**
   * Does something with the records. Waits for the file when it is loading, since records that are
   * missing would look as if there were none.
   *
   * @throws Error with a message for people when it cannot be loaded.
   */
  async withRecords<T>(work: (records: Records) => Promise<T>, signal: AbortSignal): Promise<T> {
    return this.#whenOpened(async ({ records }) => work(records), signal);
  }

  /** What its symbol in a legend is. Waits as {@link withRecords} does. */
  async kind(signal: AbortSignal): Promise<SymbolKind> {
    return this.#whenOpened(async ({ kind }) => kind, signal);
  }

  /**
   * Finds out whether styles can be used with this file. Waits for it when it is loading, but does not
   * begin to load it.
   *
   * @throws Error when a rule is wrong, or the file cannot be loaded.
   */
  async checkStyles(styles: readonly NamedStyle[]): Promise<void> {
    if (this.#status.type !== "waiting") {
      const { name = "" } = this.#details;
      await this.#whenOpened(
        async ({ fields }) => checkFields({ name, styles }, fields),
        this.#stop.signal,
      );
    }
  }

  /** Uses other styles from now on, which {@link checkStyles} found to be right. */
  setStyles(styles: readonly NamedStyle[]): void {
    this.#details = { ...this.#details, styles };
    if (this.#opened !== undefined) {
      this.#opened = { ...this.#opened, rules: this.#ruleChoice(this.#opened) };
    }
  }

  async #whenOpened<T>(work: (opened: Opened) => Promise<T>, signal: AbortSignal): Promise<T> {
    this.start();
    await this.#opening;
    signal.throwIfAborted();
    const done = await this.#use(async (opened) => ({ answer: await work(opened) }));
    if (done === undefined) {
      const status = this.#status;
      throw new Error(status.type === "failed" ? status.message : "The file is not loaded");
    }
    return done.answer;
  }

  /** Does something with the file. When that has changed, it is opened again before. */
  async #use<T>(work: (opened: Opened) => Promise<T>): Promise<T | undefined> {
    const opened = this.#opened;
    if (opened === undefined) {
      return undefined;
    }
    try {
      return await work(opened);
    } catch (error) {
      if (!(error instanceof FileChanged)) {
        throw error;
      }
      // With other styles, it is still the same file.
      if (this.#opened?.source === opened.source) {
        if (this.#opening === undefined && performance.now() - this.#openedAt < LEAST_BETWEEN) {
          throw error;
        }
        await (this.#opening ?? this.#open(true));
      }
      return this.#opened === undefined ? undefined : work(this.#opened);
    }
  }

  async #open(isAgain: boolean): Promise<void> {
    this.#opening = this.#load(isAgain).finally(() => {
      this.#opening = undefined;
    });
    return this.#opening;
  }

  /** Loads the file. Afterwards, the status says how it went. */
  async #load(isAgain: boolean): Promise<void> {
    const { signal } = this.#stop;
    const start = performance.now();
    const before = this.#read;
    this.#status = { type: "loading", bytes: 0 };
    const onBytes = (bytes: number, total: number | undefined): void => {
      this.#read = before + bytes;
      if (this.#status.type === "loading") {
        this.#status = { type: "loading", bytes, ...(total !== undefined && { total }) };
        this.#onChange(false);
      }
    };
    const { web, maxBytes } = this.#shared;
    const last = this.#opened;
    try {
      const files = await findFiles(this.#data, web, { maxBytes, onBytes, signal, isAgain });
      const opened = await openFile(files, {
        details: this.#details,
        shared: this.#shared,
        isFromServer: typeof this.#data.data === "string",
        signal,
        start,
      });
      signal.throwIfAborted();
      // Made last, since the styles can be other ones than when it began.
      this.#opened = { ...opened, rules: this.#ruleChoice(opened) };
      const { features, bbox, warnings, milliseconds, problems } = opened;
      this.#status = {
        type: "loaded",
        milliseconds,
        features,
        problems: problems.count,
        read: this.#read,
        warnings: warnings(),
        ...(bbox !== undefined && { bbox }),
      };
    } catch (error) {
      this.#opened = undefined;
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message, features: 0 };
    }
    last?.source.dispose();
    this.#openedAt = performance.now();
    if (!signal.aborted) {
      this.#onChange(true);
    }
  }

  #ruleChoice({ table, fields, count }: OpenedFile): RuleChoice {
    const { rules = [], styles = [] } = this.#details;
    const all = [...rules, ...styles.flatMap((style) => style.rules ?? [])];
    return new RuleChoice(all, table, fields, count);
  }
}
