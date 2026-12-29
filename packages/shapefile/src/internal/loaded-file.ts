/** One shapefile: opens it, and gives its shapes and the attributes of its records. */
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type Attributes,
  openShapefile,
  type OpenShapefile,
  type ShapefileReport,
} from "@shapefile-ts/parser";

import type {
  ShapefileData,
  ShapefileLayerDetails,
  ShapefileProjector,
  ShapefileStatus,
} from "../types.js";
import type { Budget } from "./budget.js";
import { union } from "./boxes.js";
import { type Files, findFiles, type TableFiles } from "./files.js";
import { Pace } from "./pace.js";
import { PartShapes } from "./part-shapes.js";
import { type Placement, placementOf } from "./placement.js";
import { prepare, type Prepared } from "./prepare.js";
import { FileChanged } from "./remote-file.js";
import { type ShapeSource, wholeShapes } from "./shape-source.js";
import type { Web } from "./web.js";

/** What is usual, and no problem: files that are not needed, and guesses that are mostly right. */
const USUAL: ReadonlySet<string> = new Set(["missingIndex", "guessedEncoding", "missingMemos"]);
/** A file that has changed is opened again, but not more often than this, in milliseconds. */
const LEAST_BETWEEN = 10_000;

/** What all files of the plugin share. */
export interface Shared {
  readonly web: Web;
  readonly budget: Budget;
  readonly maxBytes: number;
  /** The function of the application for other coordinate systems. */
  readonly projector?: ShapefileProjector | undefined;
}

export type FileStatus = ShapefileStatus | { readonly type: "waiting" };

/** Tells what is wrong with a file. The same can be found twice, since the table is opened twice. */
class Problems {
  readonly #found = new Set<string>();

  readonly onReport = ({ reason, file, record, offset }: ShapefileReport): void => {
    if (!USUAL.has(reason)) {
      this.#found.add([reason, file, record, offset].join(" "));
    }
  };

  get count(): number {
    return this.#found.size;
  }
}

interface Opened {
  readonly source: ShapeSource;
  readonly shapes: number;
  readonly bbox: BoundingBox | undefined;
  /** For people. There can be more of them when more was read. */
  readonly warnings: () => readonly string[];
  readonly problems: Problems;
  readonly milliseconds: number;
  /** The table, which is opened once it is needed. Nothing when there is none that can be read. */
  readonly table: () => Promise<OpenShapefile | undefined>;
}

const areDegrees = ([west, south, east, north]: BoundingBox): boolean =>
  west >= -360 && south >= -90.001 && east <= 360 && north <= 90.001;

function checkPlace(prj: string | undefined, bbox: BoundingBox | undefined): void {
  if (prj === undefined && bbox !== undefined && !areDegrees(bbox)) {
    throw new Error(
      "There is no .prj that says where the shapes are, and their positions are not degrees",
    );
  }
}

/** The box that the header states. It can be anything when there are no shapes. */
function statedBox({ box, type }: OpenShapefile): BoundingBox | undefined {
  return box === null ||
    type === null ||
    !box.every(Number.isFinite) ||
    box[0] > box[2] ||
    box[1] > box[3]
    ? undefined
    : box;
}

/** Makes something once, when it is first asked for. When that fails, it is tried again. */
function lazily<T>(make: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | undefined;
  return async () => {
    made ??= make();
    try {
      return await made;
    } catch (error) {
      made = undefined;
      throw error;
    }
  };
}

export class LoadedFile {
  readonly #data: ShapefileData;
  readonly #details: Pick<ShapefileLayerDetails, "encoding" | "requests">;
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
    details: Pick<ShapefileLayerDetails, "encoding" | "requests">,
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

  /** The shapes that touch a box in degrees. There are none before it is loaded. */
  async near(box: BoundingBox, signal: AbortSignal, isAhead = false): Promise<readonly Prepared[]> {
    return (await this.#use(async ({ source }) => source.near(box, signal, isAhead))) ?? [];
  }

  /** The attributes of a record. Nothing for one that is deleted. */
  async attributes(number: number, signal: AbortSignal): Promise<Attributes | undefined> {
    return this.#use(async ({ table }) => {
      const open = await table();
      if (open === undefined || number > open.count) {
        return {};
      }
      return (await open.record(number, { signal }))?.attributes;
    });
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
      if (this.#opened === opened) {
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
      const opened = await this.#openFiles(files, signal, start);
      signal.throwIfAborted();
      this.#opened = opened;
      const { shapes, bbox, warnings, milliseconds, problems } = opened;
      this.#status = {
        type: "loaded",
        milliseconds,
        shapes,
        problems: problems.count,
        read: this.#read,
        warnings: warnings(),
        ...(bbox !== undefined && { bbox }),
      };
    } catch (error) {
      this.#opened = undefined;
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message };
    }
    last?.source.dispose();
    this.#openedAt = performance.now();
    if (!signal.aborted) {
      this.#onChange(true);
    }
  }

  async #openFiles(files: Files, signal: AbortSignal, start: number): Promise<Opened> {
    const problems = new Problems();
    const { encoding, requests } = this.#details;
    const options = {
      errors: "report",
      onReport: problems.onReport,
      requests: { atOnce: 8, ...requests },
      ...(encoding !== undefined && { encoding }),
    } as const;
    let placement: Placement = {};
    const tableFiles = files.isWhole ? await files.table() : {};
    const file = await openShapefile(
      { ...files.shapes, ...tableFiles },
      {
        ...options,
        // The table is only read to find out which records are deleted.
        fields: [],
        projectFrom: (text) => {
          placement = placementOf(text, this.#shared.projector);
          return placement.project;
        },
      },
    );
    const table = lazily(async () => {
      const found: TableFiles = files.isWhole ? tableFiles : await files.table();
      const { dbf } = found;
      return dbf === undefined
        ? undefined
        : openShapefile({ ...found, dbf }, { ...options, inexactIntegers: "round" }).catch(
            (error: unknown) => {
              // One that is no table is a problem that is reported, and the shapes do not need it.
              if (error instanceof Error && error.name === "ShapefileError") {
                return undefined;
              }
              throw error;
            },
          );
    });
    const shapes = files.isWhole ? await this.#readAll(file, placement, signal) : undefined;
    const stated = statedBox(file);
    const place = files.isWhole ? undefined : placement.within?.(stated);
    const bbox = files.isWhole ? shapes?.bbox : place === undefined ? stated : place.bbox;
    checkPlace(file.prj, bbox);
    const { warning, isConverted, hasFailed } = placement;
    const { qix, sbn } = files.shapes;
    const isSlow =
      !files.isWhole &&
      typeof this.#data.data === "string" &&
      qix === undefined &&
      sbn === undefined;
    return {
      source:
        shapes?.source ?? new PartShapes(file, this.#shared.budget, place?.toFile, isConverted),
      shapes: shapes?.count ?? file.count,
      bbox,
      problems,
      table,
      warnings: () => [
        ...(warning === undefined ? [] : [warning]),
        ...(hasFailed?.() === true
          ? ["Some positions could not be converted to degrees, and are left out"]
          : []),
        ...(isSlow
          ? ["There is no .qix beside the .shp, so the first image has to look at every shape"]
          : []),
      ],
      milliseconds: performance.now() - start,
    };
  }

  async #readAll(
    file: OpenShapefile,
    { isConverted }: Placement,
    signal: AbortSignal,
  ): Promise<{
    readonly source: ShapeSource;
    readonly count: number;
    readonly bbox: BoundingBox | undefined;
  }> {
    const shapes: Prepared[] = [];
    const pace = new Pace(signal);
    let count = 0;
    let bbox: BoundingBox | undefined;
    for await (const { number, shape } of file.records({ signal })) {
      const found = shape === null ? [] : prepare(number, shape, isConverted);
      count += found.length === 0 ? 0 : 1;
      for (const one of found) {
        shapes.push(one);
        bbox = bbox === undefined ? one.box : union(bbox, one.box);
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    return { source: wholeShapes(shapes), count, bbox };
  }
}
