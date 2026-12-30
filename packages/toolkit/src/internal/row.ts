/** The features of a layer as they are kept in memory. */
import type { BoundingBox, FeatureValue } from "@map-worker/core/plugin";

export type Properties = Readonly<Record<string, FeatureValue>>;

/** A feature as it is kept. It is never changed, only replaced. */
export interface Row {
  readonly id: string;
  /** Its place in the drawing. */
  readonly order: number;
  readonly wkb: Uint8Array | undefined;
  readonly properties: Properties;
}

/** One with a geometry that has positions. */
export interface Placed extends Row {
  readonly wkb: Uint8Array;
  readonly box: BoundingBox;
}

export function isPlaced(row: Row): row is Placed {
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
