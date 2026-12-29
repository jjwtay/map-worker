/** Finds the files of a layer: on a server, in a zip, or among those that the user has chosen. */
import { fflateAdapter } from "@shapefile-ts/zip-adapter-fflate";

import type { ShapefileLayer } from "../types.js";
import type { Web } from "./web.js";

/** The files that are used, by their extension. */
const EXTENSIONS = ["shp", "dbf", "prj", "cpg", "dbt", "fpt"] as const;
type Extension = (typeof EXTENSIONS)[number];
/** Those that are asked for beside a `.shp` on a server. Few tables have memos. */
const BESIDE = ["dbf", "prj", "cpg"] as const;

type Content = Uint8Array<ArrayBuffer> | Blob;
/** The files of one shapefile. */
export type Files = Partial<Record<Extension, Content>> & { readonly shp: Content };

export interface FindOptions {
  /** The most bytes that all files can have together. */
  readonly maxBytes: number;
  /** Is called with how much there is so far, and how much there will be when that is known. */
  readonly onBytes: (bytes: number, total: number | undefined) => void;
  readonly signal: AbortSignal;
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

  add(bytes: number): void {
    this.#bytes += bytes;
    this.#check(this.#bytes);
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

/** The bytes of an answer. Safari cannot go through a stream with `for await`. */
async function bodyOf({ body }: Response, progress: Progress): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  try {
    for (;;) {
      const next = await reader?.read();
      if (next === undefined || next.done) {
        break;
      }
      progress.add(next.value.length);
      chunks.push(next.value);
    }
  } finally {
    await reader?.cancel().catch(() => {});
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** Some servers have a page for whatever is not there, with a status as if it were. */
const isPage = ({ headers }: Response): boolean =>
  /^text\/html\b/i.test(headers.get("Content-Type") ?? "");

/** Loads a file. Gives nothing for one that is not there, unless it `isNeeded`. */
async function download(
  url: string,
  web: Web,
  progress: Progress,
  signal: AbortSignal,
  isNeeded: boolean,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  progress.asked();
  const answer = await web.get(url, signal);
  // S3 answers with 403 when it does not want to say that a file is not there.
  const isMissing = [403, 404, 410].includes(answer.status) || (answer.ok && isPage(answer));
  if (!answer.ok || isMissing) {
    await answer.body?.cancel();
    if (isMissing && !isNeeded) {
      progress.answered(0);
      return undefined;
    }
    throw new Error(
      answer.ok
        ? `The server answered with a web page, and not with "${url}"`
        : `The server answered to "${url}" with status ${answer.status}`,
    );
  }
  // The length is that of what is sent, which is less than what arrives here when it is compressed.
  const length = answer.headers.get("Content-Encoding")
    ? null
    : answer.headers.get("Content-Length");
  progress.answered(length === null ? undefined : Number(length));
  return bodyOf(answer, progress);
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

async function fromServer(url: string, web: Web, options: FindOptions): Promise<Files> {
  const progress = new Progress(options);
  // When one of them fails, the others are not needed any more.
  const own = new AbortController();
  const signal = AbortSignal.any([options.signal, own.signal]);
  try {
    const [shp, ...others] = await Promise.all([
      download(url, web, progress, signal, true),
      ...BESIDE.map(async (extension) =>
        download(besides(url, extension), web, progress, signal, false),
      ),
    ]);
    const found = BESIDE.flatMap((extension, index) => {
      const content = others[index];
      return content === undefined ? [] : [[extension, content] as const];
    });
    return { shp: shp ?? new Uint8Array(0), ...Object.fromEntries(found) };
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
): Promise<Files> {
  const name = chosen(entries, path);
  const found: Partial<Record<Extension, Content>> = {};
  let bytes = 0;
  for (const extension of EXTENSIONS) {
    const entry = entries.find((one) => one.path.toLowerCase() === `${name}.${extension}`);
    if (entry !== undefined) {
      const content = await entry.read(maxBytes - bytes);
      signal.throwIfAborted();
      bytes += content instanceof Blob ? content.size : content.length;
      if (bytes > maxBytes) {
        throw new TooLarge(maxBytes);
      }
      found[extension] = content;
    }
  }
  onBytes(bytes, bytes);
  return { ...found, shp: found.shp ?? new Uint8Array(0) };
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
    return fromEntries(await entriesOfZip(content, options.maxBytes), path, options);
  }
  if (!startsWith(start, 0, 0, 0x27, 0x0a)) {
    throw new Error("The file is neither a .shp nor a zip");
  }
  return fromEntries([{ path: "file.shp", read: async () => content }], undefined, options);
}

/**
 * Finds the files of a layer, and loads those that are on a server or in a zip.
 *
 * @throws Error with a message for people.
 */
export async function findFiles(
  { data, path }: Pick<ShapefileLayer, "name" | "data" | "path">,
  web: Web,
  options: FindOptions,
): Promise<Files> {
  if (typeof data === "string") {
    if (SHP.test(new URL(data).pathname)) {
      return fromServer(data, web, options);
    }
    const content = await download(data, web, new Progress(options), options.signal, true);
    return fromContent(content ?? new Uint8Array(0), path, options);
  }
  if (data instanceof Blob) {
    return fromContent(data, path, options);
  }
  const [only] = data;
  return only !== undefined && data.length === 1 && !/\.(?:dbf|prj|cpg)$/i.test(only.name)
    ? fromContent(only, path, options)
    : fromEntries(
        data.map((file) => ({ path: file.name, read: async () => file })),
        path,
        options,
      );
}
