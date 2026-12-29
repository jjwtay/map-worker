/** One layer: loads its shapefile, and keeps what is needed to draw it and to answer clicks. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { type Look, lookOf } from "@map-worker/features/drawing";
import type { Shape } from "@map-worker/features/store";
import {
  type Attributes,
  openShapefile,
  type OpenShapefile,
  type ShapefileReport,
} from "@shapefile-ts/parser";

import type { ShapefileLayer, ShapefileStatus } from "../types.js";
import { type Files, findFiles } from "./files.js";
import { Pace } from "./pace.js";
import { type Placement, placementOf } from "./placement.js";
import { prepare, type Prepared } from "./prepare.js";
import { type Dots, overlaps, type SeenArea, visibleWkb } from "./visible.js";
import type { Web } from "./web.js";

/** What is usual, and no problem: files that are not needed, and guesses that are mostly right. */
const USUAL: ReadonlySet<string> = new Set(["missingIndex", "guessedEncoding", "missingMemos"]);

type Loaded = Omit<Extract<ShapefileStatus, { type: "loaded" }>, "milliseconds">;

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

function boxAround(shapes: readonly Prepared[]): BoundingBox | undefined {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { box } of shapes) {
    west = Math.min(west, box[0]);
    south = Math.min(south, box[1]);
    east = Math.max(east, box[2]);
    north = Math.max(north, box[3]);
  }
  return west === Infinity ? undefined : [west, south, east, north];
}

const areDegrees = ([west, south, east, north]: BoundingBox): boolean =>
  west >= -360 && south >= -90.001 && east <= 360 && north <= 90.001;

export class LoadedLayer {
  readonly name: string;
  readonly title: string;
  readonly look: Look;
  readonly #source: ShapefileLayer;
  readonly #stop = new AbortController();
  #status: ShapefileStatus = { type: "loading", bytes: 0 };
  /** In the order of the file, the first at the bottom. */
  #shapes: readonly Prepared[] = [];
  #table: OpenShapefile | undefined;

  constructor(source: ShapefileLayer) {
    this.name = source.name;
    this.title = source.title ?? source.name;
    this.look = lookOf(source.style);
    this.#source = source;
  }

  get status(): ShapefileStatus {
    return this.#status;
  }

  /** Stops the loading. */
  stop(): void {
    this.#stop.abort();
  }

  /** Loads the files. Afterwards, the status says how it went. */
  async load(web: Web, maxBytes: number, onProgress: () => void): Promise<void> {
    const start = performance.now();
    const { signal } = this.#stop;
    const onBytes = (bytes: number, total: number | undefined): void => {
      this.#status = { type: "loading", bytes, ...(total !== undefined && { total }) };
      onProgress();
    };
    try {
      const files = await findFiles(this.#source, web, { maxBytes, onBytes, signal });
      const loaded = await this.#read(files, signal);
      this.#status = { ...loaded, milliseconds: performance.now() - start };
    } catch (error) {
      this.#shapes = [];
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message };
    }
  }

  async #read(files: Files, signal: AbortSignal): Promise<Loaded> {
    const { shp, dbf, prj, ...others } = files;
    const problems = new Problems();
    const { onReport } = problems;
    const { encoding } = this.#source;
    const options = {
      errors: "report",
      onReport,
      ...(encoding !== undefined && { encoding }),
    } as const;
    let placement: Placement = {};
    const file = await openShapefile(
      { shp, ...others, ...(dbf !== undefined && { dbf }), ...(prj !== undefined && { prj }) },
      {
        ...options,
        // The table is only read to find out which records are deleted.
        fields: [],
        projectFrom: (text) => {
          placement = placementOf(text);
          return placement.project;
        },
      },
    );
    const shapes: Prepared[] = [];
    const pace = new Pace(signal);
    let count = 0;
    for await (const { number, shape } of file.records({ signal })) {
      const found = shape === null ? [] : prepare(number, shape);
      count += found.length === 0 ? 0 : 1;
      shapes.push(...found);
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    const bbox = boxAround(shapes);
    if (file.prj === undefined && bbox !== undefined && !areDegrees(bbox)) {
      throw new Error(
        "There is no .prj that says where the shapes are, and their positions are not degrees",
      );
    }
    if (dbf !== undefined) {
      this.#table = await openShapefile(
        { dbf, ...others },
        { ...options, inexactIntegers: "round" },
        // What is wrong with it was reported before, and the shapes can be drawn without it.
      ).catch(() => undefined);
    }
    signal.throwIfAborted();
    this.#shapes = shapes;
    const { warning } = placement;
    return {
      type: "loaded",
      shapes: count,
      problems: problems.count,
      ...(bbox !== undefined && { bbox }),
      ...(warning !== undefined && { warning }),
    };
  }

  /** What can be seen of the shapes in a part of an image, the first at the bottom. */
  async shapes(area: SeenArea, signal: AbortSignal, dots?: Dots): Promise<readonly Shape[]> {
    const found: Shape[] = [];
    const pace = new Pace(signal);
    for (const shape of this.#shapes) {
      if (!overlaps(shape.box, area.box)) {
        continue;
      }
      const wkb = visibleWkb(shape, area, dots);
      if (wkb !== undefined) {
        found.push({ id: String(shape.number), wkb });
      }
      if (pace.isTired()) {
        await pace.rest();
      }
    }
    return found;
  }

  /** The attributes of a record. There are none without a table. */
  async attributes(id: string, signal: AbortSignal): Promise<Attributes> {
    return (await this.#table?.record(Number(id), { signal }))?.attributes ?? {};
  }
}
