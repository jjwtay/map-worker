/** Opens a shapefile: its shapes, its table, and what is known of it. */
import type { BoundingBox, FeatureField } from "@map-worker/core/plugin";
import type { Projections } from "@map-worker/toolkit";
import { type SymbolKind, union } from "@map-worker/toolkit/drawing";
import { Pace, type Web } from "@map-worker/toolkit/loading";
import { openShapefile, type OpenShapefile, type OpenShapefileOptions } from "@shapefile-ts/parser";

import type { ShapefileLayerDetails } from "../types.js";
import type { Budget } from "./budget.js";
import { checkFields } from "./check-fields.js";
import type { Files, TableFiles } from "./file-types.js";
import { PartShapes } from "./part-shapes.js";
import { type Placement, placementOf } from "./placement.js";
import { prepare, type Prepared } from "./prepare.js";
import { Problems } from "./problems.js";
import { fieldsOf } from "./record-fields.js";
import { Records } from "./records.js";
import { type ShapeSource, wholeShapes } from "./shape-source.js";

/** What all files of the plugin share. */
export interface Shared {
  readonly web: Web;
  readonly budget: Budget;
  readonly maxBytes: number;
  /** The function of the application for other coordinate systems. */
  readonly projections?: Projections | undefined;
}

/** What a file needs to know of its layer. */
export type FileDetails = Partial<
  Pick<ShapefileLayerDetails, "name" | "encoding" | "requests" | "rules" | "styles">
>;

/** A shapefile that is open. */
export interface OpenedFile {
  readonly source: ShapeSource;
  /** How many shapes there are, or records when it is read in parts. */
  readonly features: number;
  readonly bbox: BoundingBox | undefined;
  /** For people. There can be more of them when more was read. */
  readonly warnings: () => readonly string[];
  readonly problems: Problems;
  readonly milliseconds: number;
  /** The table. Nothing when there is none that can be read. */
  readonly table: OpenShapefile | undefined;
  /** The records, for WFS. */
  readonly records: Records;
  readonly fields: readonly FeatureField[];
  /** How many records there are. */
  readonly count: number;
  /** What its symbol in a legend is. */
  readonly kind: SymbolKind;
}

interface OpenOptions {
  readonly details: FileDetails;
  readonly shared: Shared;
  readonly isFromServer: boolean;
  readonly signal: AbortSignal;
  /** When it began to load, for `milliseconds`. */
  readonly start: number;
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

function kindOf(type: OpenShapefile["type"]): SymbolKind {
  switch (type) {
    case "point":
    case "multipoint":
      return "point";
    case "polyline":
      return "line";
    default:
      return "area";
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

/** Nothing when there is no table that can be read. */
async function openTable(
  found: TableFiles,
  options: OpenShapefileOptions,
): Promise<OpenShapefile | undefined> {
  const { dbf } = found;
  if (dbf === undefined) {
    return undefined;
  }
  try {
    return await openShapefile({ ...found, dbf }, { ...options, inexactIntegers: "round" });
  } catch (error) {
    // One that is no table is a problem that is reported, and the shapes do not need it.
    if (error instanceof Error && error.name === "ShapefileError") {
      return undefined;
    }
    throw error;
  }
}

/** Reads all shapes into memory. */
async function readAll(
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

/**
 * Opens a shapefile whose files were found.
 *
 * @throws Error with a message for people, also when a rule of the layer does not fit its fields.
 */
export async function openFile(
  files: Files,
  {
    details: { name = "", rules = [], styles = [], encoding, requests },
    shared: { budget, projections },
    isFromServer,
    signal,
    start,
  }: OpenOptions,
): Promise<OpenedFile> {
  const problems = new Problems();
  const options = {
    errors: "report",
    onReport: problems.onReport,
    requests: { atOnce: 8, ...requests },
    ...(encoding !== undefined && { encoding }),
  } as const;
  let placement: Placement = {};
  const found = files.table();
  const opening = found.then(async (all) => openTable(all, options));
  // When the shapes fail, nothing waits for this.
  opening.catch(() => {});
  const file = await openShapefile(
    { ...files.shapes, ...(files.isWhole && (await found)) },
    {
      ...options,
      // The table is only read to find out which records are deleted.
      fields: [],
      projectFrom: (text) => {
        placement = placementOf(text, projections);
        return placement.project;
      },
    },
  );
  const shapes = files.isWhole ? await readAll(file, placement, signal) : undefined;
  const stated = statedBox(file);
  const place = files.isWhole ? undefined : placement.within?.(stated);
  const bbox = files.isWhole ? shapes?.bbox : place === undefined ? stated : place.bbox;
  checkPlace(file.prj, bbox);
  const { warning, isConverted, hasFailed } = placement;
  const toFile = place?.toFile;
  const table = await opening;
  const fields = fieldsOf(table?.fields ?? []);
  await checkFields({ name, rules, styles }, fields);
  const source = shapes?.source ?? new PartShapes(file, budget, toFile, isConverted);
  const { qix, sbn } = files.shapes;
  const isSlow = !files.isWhole && isFromServer && qix === undefined && sbn === undefined;
  return {
    source,
    records: new Records({ file, table, source, toFile, isConverted }),
    fields,
    count: file.count,
    kind: kindOf(file.type),
    features: shapes?.count ?? file.count,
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
