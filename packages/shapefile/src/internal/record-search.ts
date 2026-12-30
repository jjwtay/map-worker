/** Finds the records of a shapefile that are asked for, by their numbers and the box they touch. */
import type { BoundingBox, FeatureSelection } from "@map-worker/core/plugin";
import { overlaps } from "@map-worker/toolkit/drawing";
import { Pace } from "@map-worker/toolkit/loading";
import type { OpenShapefile, ShpRecord } from "@shapefile-ts/parser";

import { prepare } from "./prepare.js";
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

/** How many records there are. The shapes and the table can have other numbers of them. */
export const countOf = ({ file, table }: RecordFiles): number =>
  Math.max(file.count, table?.count ?? 0);

/**
 * The rows that are read at once, at most and at least. It begins with few, since a page can be full
 * soon, and takes twice as many each time, since each request to a server far away takes its time.
 */
const [MOST_ROWS, LEAST_ROWS] = [1024, 16];

function numberOf(id: string): number {
  // Others, such as "01" and "1.0", are no ids that this has given.
  return /^[1-9]\d*$/.test(id) ? Number(id) : 0;
}

function* allUpTo(count: number): Generator<number> {
  for (let number = 1; number <= count; number += 1) {
    yield number;
  }
}

/** The records whose box touches one in degrees. */
async function* within(
  { file, source, toFile, isConverted }: RecordFiles,
  box: BoundingBox,
  asked: readonly number[] | undefined,
  signal: AbortSignal,
): AsyncGenerator<number> {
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
    shape !== null && prepare(number, shape, isConverted).some((shown) => overlaps(shown.box, box));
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

/**
 * The numbers that fit, in the order of the file and in short lists. Some can be deleted, or not
 * meet the condition.
 *
 * @param needed - How many will be needed, when all of them are there.
 */
export async function* numbersOf(
  files: RecordFiles,
  { ids, bbox }: Pick<FeatureSelection, "ids" | "bbox">,
  needed: number,
  signal: AbortSignal,
): AsyncGenerator<readonly number[]> {
  let size = Math.min(MOST_ROWS, Math.max(LEAST_ROWS, needed));
  const pace = new Pace(signal);
  const count = countOf(files);
  const asked =
    ids &&
    [...new Set(ids.map(numberOf))]
      .filter((number) => number > 0 && number <= count)
      .toSorted((a, b) => a - b);
  let list: number[] = [];
  const numbers =
    bbox === undefined ? (asked ?? allUpTo(count)) : within(files, bbox, asked, signal);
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
