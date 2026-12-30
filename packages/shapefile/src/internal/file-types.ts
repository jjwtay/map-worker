/** The files of a shapefile, and how to find them. */
import type { ReadRange } from "@shapefile-ts/parser";

/** A file that is in memory, or on the computer of the user. */
export type Content = Uint8Array<ArrayBuffer> | Blob;
export type Source = Content | ReadRange;

/** The table, with what is needed to read it. */
export interface TableFiles {
  readonly dbf?: Source;
  readonly cpg?: Content;
  readonly dbt?: Content;
  readonly fpt?: Content;
}

/** The shapes, with what is needed to find them. */
export interface ShapeFiles {
  readonly shp: Source;
  readonly shx?: Source;
  readonly qix?: Source;
  readonly sbn?: Source;
  readonly prj?: Content;
}

/** The files of one shapefile. */
export interface Files {
  readonly shapes: ShapeFiles;
  /** Whether all shapes should be read at once, and stay in memory. */
  readonly isWhole: boolean;
  /** The table. When the shapes are read in parts, only its header is loaded. */
  readonly table: () => Promise<TableFiles>;
}

export interface FindOptions {
  /** The most bytes that all files can have together that are loaded whole. */
  readonly maxBytes: number;
  /** Is called with how much there is so far, and how much there will be when that is known. */
  readonly onBytes: (bytes: number, total: number | undefined) => void;
  readonly signal: AbortSignal;
  /** Whether they were read before, and one of them has changed. */
  readonly isAgain?: boolean;
}

export class TooLarge extends Error {
  constructor(maxBytes: number) {
    super(`The files have more than ${maxBytes} bytes, which is the "maxBytes" of the plugin`);
  }
}

/** The files that were found, without those that were not. */
export function present<T extends object>(files: { readonly [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(
    Object.entries(files).filter(([, content]) => content !== undefined),
  ) as T;
}
