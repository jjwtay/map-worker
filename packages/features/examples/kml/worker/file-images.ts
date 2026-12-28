/** Gets the images that the overlays and icons of one file link to, each once. */
import type { ZipEntry } from "@kml-ts/parser";

import type { Images } from "./images.js";
import type { Web } from "./web.js";

/** The most bytes of one image in an archive, unpacked from it: 300 MB. */
const MAX_IMAGE_BYTES = 300_000_000;

type Found =
  | { readonly type: "loading" }
  | { readonly type: "ready"; readonly blob: Blob }
  | { readonly type: "failed"; readonly message: string };

/** Stands for an archive, so that its paths can be those of a URL. */
const HOST = "http://archive/";

const LOADING: Found = { type: "loading" };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// A URL has all rules for `..`, `\` and escapes, and the archive is the server.
const pathOf = (link: string, base: string): string => {
  const { pathname } = new URL(link, base);
  try {
    return decodeURIComponent(pathname).toLowerCase();
  } catch {
    return pathname.toLowerCase();
  }
};

/** Finds files of an archive by the links in its main KML file. */
export function archiveLookup(
  main: string,
  entries: readonly ZipEntry[],
): (link: string) => ZipEntry | undefined {
  // An icon can be of a style in another KML file. Its link starts there, but the style does not say so.
  const others = entries.map(({ path }) => path).filter((path) => /\.kml$/i.test(path));
  const bases = new Set([main, ...others].map((path) => new URL(".", new URL(path, HOST)).href));
  const byPath = new Map<string, ZipEntry>();
  for (const entry of entries) {
    const path = `/${entry.path.replaceAll("\\", "/").toLowerCase()}`;
    if (!byPath.has(path)) {
      byPath.set(path, entry);
    }
  }
  return (link) => {
    for (const base of bases) {
      const entry = byPath.get(pathOf(link, base));
      if (entry !== undefined) {
        return entry;
      }
    }
    return undefined;
  };
}

export class FileImages {
  readonly #found = new Map<string, Found>();
  readonly #web: Web;
  readonly #images: Images;
  readonly #signal: AbortSignal;
  /** The address of the KML file, when it is from the web. */
  readonly #base: string | undefined;
  /** Not there while the file is loading, since the archive is looked at after that. */
  #inArchive: ((link: string) => ZipEntry | undefined) | undefined;
  #isLoaded = false;

  constructor(web: Web, images: Images, base: string | undefined, signal: AbortSignal) {
    this.#web = web;
    this.#images = images;
    this.#base = base;
    this.#signal = signal;
  }

  /** The file is read. With an archive, its images can be found now. */
  loaded(inArchive: ((link: string) => ZipEntry | undefined) | undefined): void {
    this.#isLoaded = true;
    this.#inArchive = inArchive;
  }

  /** What there is to say of an image that is needed and not there. */
  missing(link: string): Exclude<Found, { readonly type: "ready" }> | undefined {
    const found = this.#found.get(link);
    return found?.type === "ready" ? undefined : found;
  }

  /** The image of a link as it is now. When it has to be loaded, `onDone` is called after that. */
  get(link: string, onDone: () => void): Found {
    const before = this.#found.get(link);
    if (before !== undefined) {
      return before;
    }
    const isAbsolute = URL.canParse(link);
    if (!isAbsolute && !this.#isLoaded) {
      return LOADING;
    }
    this.#found.set(link, LOADING);
    this.#load(link, isAbsolute).then(
      (blob) => this.#done(link, { type: "ready", blob }, onDone),
      (error: unknown) => this.failed(link, error, onDone),
    );
    return LOADING;
  }

  failed(link: string, error: unknown, onDone: () => void): void {
    this.#done(link, { type: "failed", message: messageOf(error) }, onDone);
  }

  /** Forgets what failed, so that it is tried again. Says whether there was any. */
  retry(): boolean {
    let isAny = false;
    for (const [link, { type }] of this.#found) {
      if (type === "failed") {
        this.#found.delete(link);
        isAny = true;
      }
    }
    return isAny;
  }

  dispose(): void {
    for (const found of this.#found.values()) {
      if (found.type === "ready") {
        this.#images.forget(found.blob);
      }
    }
    this.#found.clear();
  }

  #done(link: string, found: Found, onDone: () => void): void {
    if (!this.#signal.aborted) {
      this.#found.set(link, found);
      onDone();
    }
  }

  async #load(link: string, isAbsolute: boolean): Promise<Blob> {
    if (!isAbsolute && this.#inArchive !== undefined) {
      const entry = this.#inArchive(link);
      if (entry === undefined) {
        throw new Error(`The archive has no file "${link}"`);
      }
      return new Blob([new Uint8Array(await entry.bytes({ maxBytes: MAX_IMAGE_BYTES }))]);
    }
    if (!isAbsolute && this.#base === undefined) {
      throw new Error(
        `The image is another file next to the KML, "${link}", which a page cannot open. A KMZ can have both.`,
      );
    }
    const response = await this.#web.get(new URL(link, this.#base).href, this.#signal);
    return response.blob();
  }
}
