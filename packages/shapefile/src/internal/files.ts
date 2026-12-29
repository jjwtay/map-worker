/** Finds the files of a layer: on a server, in a zip, or among those that the user has chosen. */
import type { Web } from "@map-worker/toolkit/loading";
import type { ReadRange } from "@shapefile-ts/parser";
import { fflateAdapter } from "@shapefile-ts/zip-adapter-fflate";

import type { ShapefileData } from "../types.js";
import { loadWhole, openRemote } from "./remote-file.js";

/** A file that is in memory, or on the computer of the user. */
type Content = Uint8Array<ArrayBuffer> | Blob;
type Source = Content | ReadRange;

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

/** A `.shp` on a server that is not larger than this is loaded whole, with one request. */
const FIRST_BYTES = 1_000_000;
/** The same for an index. All of it is needed sooner or later, and most are smaller. */
const INDEX_BYTES = 8_000_000;
/** The same for the table of a large `.shp`. This is enough for all of its fields. */
const TABLE_BYTES = 65_536;
/** Files of the user that are not larger than this are read whole, since that is faster later. */
const WHOLE_BYTES = 50_000_000;

/** The files that are used of a zip or a list, by their extension. */
const EXTENSIONS = ["shp", "shx", "dbf", "prj", "cpg", "qix", "sbn", "dbt", "fpt"] as const;
type Extension = (typeof EXTENSIONS)[number];
type Found = Partial<Record<Extension, Content>> & { readonly shp: Content };

const sizeOf = (content: Content | undefined): number =>
  content instanceof Blob ? content.size : (content?.length ?? 0);

/** The files that were found, without those that were not. */
function present<T extends object>(files: { readonly [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(
    Object.entries(files).filter(([, content]) => content !== undefined),
  ) as T;
}

/** The files of a zip or a list. */
function filesOf({ shp, shx, dbf, prj, cpg, qix, sbn, dbt, fpt }: Found, isWhole: boolean): Files {
  return {
    shapes: present<ShapeFiles>({ shp, shx, prj, qix, sbn }),
    isWhole,
    table: async () => present<TableFiles>({ dbf, cpg, dbt, fpt }),
  };
}

/** A file with its path, which is read when it is needed. */
interface Entry {
  readonly path: string;
  readonly read: (left: number) => Promise<Content>;
}

class TooLarge extends Error {
  constructor(maxBytes: number) {
    super(`The files have more than ${maxBytes} bytes, which is the "maxBytes" of the plugin`);
  }
}

/** Counts the bytes of all downloads of a layer. */
class Progress {
  readonly #options: FindOptions;
  #waiting = 0;
  #bytes = 0;
  /** How much of it is of files that are loaded whole. */
  #whole = 0;
  #total: number | undefined = 0;

  constructor(options: FindOptions) {
    this.#options = options;
  }

  /** Something is asked for, so the total is not known until it is answered. */
  asked(): void {
    this.#waiting += 1;
  }

  /** @param length - What is known about its length. */
  answered(length: number | undefined): void {
    this.#waiting -= 1;
    this.#total =
      length === undefined || this.#total === undefined ? undefined : this.#total + length;
    this.#check(this.#total ?? 0);
    this.#tell();
  }

  /** @param isWhole - Whether it is of a file that is loaded whole. */
  add(bytes: number, isWhole: boolean): void {
    this.#bytes += bytes;
    this.#whole += isWhole ? bytes : 0;
    this.#check(this.#whole);
    this.#tell();
  }

  #tell(): void {
    this.#options.onBytes(this.#bytes, this.#waiting === 0 ? this.#total : undefined);
  }

  #check(bytes: number): void {
    if (bytes > this.#options.maxBytes) {
      throw new TooLarge(this.#options.maxBytes);
    }
  }
}

const SHP = /\.shp$/i;

/** The address of the file with another extension, in upper case when that of the `.shp` is. */
function besides(url: string, extension: string): string {
  const address = new URL(url);
  const isUpper = address.pathname.endsWith("P");
  address.pathname = address.pathname.replace(
    SHP,
    `.${isUpper ? extension.toUpperCase() : extension}`,
  );
  return address.href;
}

/** Loads files from a server, and counts what comes. */
class Loader {
  readonly #web: Web;
  readonly #progress: Progress;
  readonly #options: { readonly signal: AbortSignal; readonly isAgain: boolean };

  constructor(web: Web, options: FindOptions, signal = options.signal) {
    this.#web = web;
    this.#progress = new Progress(options);
    this.#options = { signal, isAgain: options.isAgain ?? false };
  }

  async whole(url: string, isNeeded: boolean): Promise<Uint8Array<ArrayBuffer> | undefined> {
    return loadWhole(url, this.#web, this.#asked(isNeeded, true));
  }

  /** The file, or a function that reads its parts when it is larger than `firstBytes`. */
  async open(
    url: string,
    firstBytes: number,
    isNeeded = false,
  ): Promise<Uint8Array<ArrayBuffer> | ReadRange | undefined> {
    return openRemote(url, this.#web, { firstBytes, ...this.#asked(isNeeded, false) });
  }

  #asked(isNeeded: boolean, isWhole: boolean) {
    let isAll = isWhole;
    this.#progress.asked();
    return {
      ...this.#options,
      isNeeded,
      onAnswer: (isAnswerWhole: boolean, bytes: number | undefined) => {
        isAll ||= isAnswerWhole;
        this.#progress.answered(bytes);
      },
      onBytes: (count: number) => this.#progress.add(count, isAll),
    };
  }
}

/**
 * Opens a `.shp` on a server. A large one is read in parts, when the server has parts and there is a
 * `.shx`. Without that, all of it would have to be read to find the first shape.
 */
async function fromServer(url: string, web: Web, options: FindOptions): Promise<Files> {
  // When one of them fails, the others are not needed any more.
  const own = new AbortController();
  const loader = new Loader(web, options, AbortSignal.any([options.signal, own.signal]));
  const beside = (extension: string): string => besides(url, extension);
  try {
    const [start, shx, qix, prj] = await Promise.all([
      loader.open(url, FIRST_BYTES, true),
      loader.open(beside("shx"), INDEX_BYTES),
      loader.open(beside("qix"), INDEX_BYTES),
      loader.whole(beside("prj"), false),
    ]);
    if (typeof start === "function" && shx !== undefined) {
      const sbn = qix === undefined ? await loader.open(beside("sbn"), INDEX_BYTES) : undefined;
      return {
        shapes: present<ShapeFiles>({ shp: start, shx, qix, sbn, prj }),
        isWhole: false,
        table: async () => {
          const [dbf, cpg] = await Promise.all([
            loader.open(beside("dbf"), TABLE_BYTES),
            loader.whole(beside("cpg"), false),
          ]);
          return present<TableFiles>({ dbf, cpg });
        },
      };
    }
    const [shp, dbf, cpg] = await Promise.all([
      typeof start === "function" ? loader.whole(url, true) : start,
      loader.whole(beside("dbf"), false),
      loader.whole(beside("cpg"), false),
    ]);
    return {
      shapes: present<ShapeFiles>({ shp: shp ?? new Uint8Array(0), prj }),
      isWhole: true,
      table: async () => present<TableFiles>({ dbf, cpg }),
    };
  } catch (error) {
    own.abort();
    throw error;
  }
}

async function startOf(content: Content): Promise<Uint8Array> {
  return content instanceof Blob
    ? new Uint8Array(await content.slice(0, 4).arrayBuffer())
    : content.subarray(0, 4);
}

const startsWith = (start: Uint8Array, ...bytes: readonly number[]): boolean =>
  bytes.every((byte, index) => start[index] === byte);

async function bytesOf(content: Content): Promise<Uint8Array> {
  return content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content;
}

async function entriesOfZip(content: Content, maxBytes: number): Promise<readonly Entry[]> {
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

async function fromEntries(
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
    if (SHP.test(new URL(data).pathname)) {
      return fromServer(data, web, options);
    }
    const content = await new Loader(web, options).whole(data, true);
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
