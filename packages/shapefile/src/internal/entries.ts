/** Chooses the files of one shapefile among those of a zip, or of a list. */
import { TooLarge } from "@map-worker/toolkit/loading";
import { fflateAdapter } from "@shapefile-ts/zip-adapter-fflate";

import {
  type Content,
  type Files,
  type FindOptions,
  present,
  type ShapeFiles,
  type TableFiles,
} from "./file-types.js";

const SHP = /\.shp$/i;

/** The files that are used of a zip or a list, by their extension. */
const EXTENSIONS = ["shp", "shx", "dbf", "prj", "cpg", "qix", "sbn", "dbt", "fpt"] as const;
type Extension = (typeof EXTENSIONS)[number];
export type Found = Partial<Record<Extension, Content>> & { readonly shp: Content };

export const sizeOf = (content: Content | undefined): number =>
  content instanceof Blob ? content.size : (content?.length ?? 0);

/** A file with its path, which is read when it is needed. */
export interface Entry {
  readonly path: string;
  readonly read: (left: number) => Promise<Content>;
}

async function bytesOf(content: Content): Promise<Uint8Array> {
  return content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content;
}

export async function entriesOfZip(content: Content, maxBytes: number): Promise<readonly Entry[]> {
  const entries = await fflateAdapter.read(await bytesOf(content));
  return entries.map(({ path, bytes }) => ({
    path,
    read: async (left) => {
      try {
        return new Uint8Array(await bytes({ maxBytes: left }));
      } catch (error) {
        throw error instanceof RangeError ? new TooLarge(maxBytes) : error;
      }
    },
  }));
}

/** The path of a shapefile, as it is compared: without the extension, in lower case. */
const keyOf = (path: string): string => path.replace(SHP, "").toLowerCase();

/** What macOS puts beside the files in a zip. */
const isOfMacOs = (path: string): boolean => /(?:^|\/)(?:__MACOSX\/|\._)/.test(path);

/** Chooses one shapefile among some files. */
function chosen(entries: readonly Entry[], path: string | undefined): string {
  const all = entries
    .map((entry) => entry.path)
    .filter((one) => SHP.test(one) && !isOfMacOs(one))
    .map((one) => one.replace(SHP, ""));
  const names = all.map((one) => `"${one}"`).join(", ");
  const [first] = all;
  if (first === undefined) {
    throw new Error("There is no .shp in it");
  }
  if (path === undefined) {
    if (all.length > 1) {
      throw new Error(
        `There are several shapefiles in it, so it needs the "path" of one: ${names}`,
      );
    }
    return keyOf(first);
  }
  if (!all.some((one) => keyOf(one) === keyOf(path))) {
    throw new Error(`There is no "${path}" in it, but ${names}`);
  }
  return keyOf(path);
}

/** Reads the files of one of the shapefiles. */
export async function fromEntries(
  entries: readonly Entry[],
  path: string | undefined,
  { maxBytes, onBytes, signal }: FindOptions,
): Promise<Found> {
  const name = chosen(entries, path);
  const found: Partial<Record<Extension, Content>> = {};
  let bytes = 0;
  for (const extension of EXTENSIONS) {
    const entry = entries.find((one) => one.path.toLowerCase() === `${name}.${extension}`);
    if (entry !== undefined) {
      const content = await entry.read(maxBytes - bytes);
      signal.throwIfAborted();
      bytes += sizeOf(content);
      found[extension] = content;
    }
  }
  onBytes(bytes, bytes);
  return { ...found, shp: found.shp ?? new Uint8Array(0) };
}

/** The files of a zip or a list. */
export function filesOf(
  { shp, shx, dbf, prj, cpg, qix, sbn, dbt, fpt }: Found,
  isWhole: boolean,
): Files {
  return {
    shapes: present<ShapeFiles>({ shp, shx, prj, qix, sbn }),
    isWhole,
    table: async () => present<TableFiles>({ dbf, cpg, dbt, fpt }),
  };
}
