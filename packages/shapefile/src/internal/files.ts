/** Finds the files of a layer: on a server, in a zip, or among those that the user has chosen. */
import type { Web } from "@map-worker/toolkit/loading";

import type { ShapefileData } from "../types.js";
import { Downloads } from "./downloads.js";
import { entriesOfZip, type Entry, filesOf, fromEntries, sizeOf } from "./entries.js";
import { type Content, type Files, type FindOptions, TooLarge } from "./file-types.js";
import { fromServer } from "./server-files.js";

/** Files of the user that are not larger than this are read whole, since that is faster later. */
const WHOLE_BYTES = 50_000_000;

async function startOf(content: Content): Promise<Uint8Array> {
  return content instanceof Blob
    ? new Uint8Array(await content.slice(0, 4).arrayBuffer())
    : content.subarray(0, 4);
}

const startsWith = (start: Uint8Array, ...bytes: readonly number[]): boolean =>
  bytes.every((byte, index) => start[index] === byte);

/** Those of the user can stay where they are, and be read in parts. */
async function fromUser(
  entries: readonly Entry[],
  path: string | undefined,
  options: FindOptions,
): Promise<Files> {
  // Nothing is read yet, so there is no limit and no progress.
  const found = await fromEntries(entries, path, {
    ...options,
    maxBytes: Infinity,
    onBytes: () => {},
  });
  const bytes = sizeOf(found.shp) + sizeOf(found.dbf);
  const isWhole = bytes <= WHOLE_BYTES;
  if (isWhole && bytes > options.maxBytes) {
    throw new TooLarge(options.maxBytes);
  }
  return filesOf(found, isWhole);
}

/** A zip, or a `.shp` alone. */
async function fromContent(
  content: Content,
  path: string | undefined,
  options: FindOptions,
): Promise<Files> {
  const start = await startOf(content);
  if (start.length === 0) {
    throw new Error("The file is empty");
  }
  if (startsWith(start, 0x50, 0x4b)) {
    const entries = await entriesOfZip(content, options.maxBytes);
    return filesOf(await fromEntries(entries, path, options), true);
  }
  if (!startsWith(start, 0, 0, 0x27, 0x0a)) {
    throw new Error("The file is neither a .shp nor a zip");
  }
  return fromUser([{ path: "file.shp", read: async () => content }], undefined, options);
}

/**
 * Finds the files of a shapefile, and loads those that have to be in memory.
 *
 * @throws Error with a message for people.
 */
export async function findFiles(
  { data, path }: ShapefileData,
  web: Web,
  options: FindOptions,
): Promise<Files> {
  if (typeof data === "string") {
    if (/\.shp$/i.test(new URL(data).pathname)) {
      return fromServer(data, web, options);
    }
    const content = await new Downloads(web, options).whole(data, true);
    return fromContent(content ?? new Uint8Array(0), path, options);
  }
  if (data instanceof Blob) {
    return fromContent(data, path, options);
  }
  const [only] = data;
  return only !== undefined && data.length === 1 && !/\.(?:dbf|prj|cpg)$/i.test(only.name)
    ? fromContent(only, path, options)
    : fromUser(
        data.map((file) => ({ path: file.name, read: async () => file })),
        path,
        options,
      );
}
