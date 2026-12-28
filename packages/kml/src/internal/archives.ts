/** Finds files in archives by the links that lead to them. */
import type { ZipEntry } from "@kml-ts/parser";

/** Stands for an archive, so that its paths can be those of a URL. */
const HOST = "http://archive/";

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
  // Icons of styles in other KML files have links that start from the main one, too.
  const base = new URL(main, HOST).href;
  const byPath = new Map<string, ZipEntry>();
  for (const entry of entries) {
    const path = `/${entry.path.replaceAll("\\", "/").toLowerCase()}`;
    if (!byPath.has(path)) {
      byPath.set(path, entry);
    }
  }
  return (link) => byPath.get(pathOf(link, base));
}

/** An archive, and which of its files is the document. */
export interface Archive {
  readonly path: string;
  readonly entries: readonly ZipEntry[];
}

/** The archives of a file. Each stands for a server, so that its files have addresses as well. */
export class Archives {
  readonly #lookups = new Map<number, (link: string) => ZipEntry | undefined>();
  #nextNumber = 0;

  /** A number for an archive. A later version of the same archive has the same one. */
  newNumber(): number {
    this.#nextNumber += 1;
    return this.#nextNumber - 1;
  }

  set(number: number, { entries }: Archive): void {
    this.#lookups.set(number, archiveLookup("", entries));
  }

  delete(number: number): void {
    this.#lookups.delete(number);
  }

  /** The address of the document in an archive. */
  static addressOf(number: number, { path }: Archive): string {
    const parts = path.replaceAll("\\", "/").split("/").map(encodeURIComponent);
    return `http://archive-${number}/${parts.join("/")}`;
  }

  /** Whether an address is one of an archive, and not of the web. */
  static has(address: string): boolean {
    return /^archive-\d+$/.test(URL.parse(address)?.hostname ?? "");
  }

  find(address: string): ZipEntry | undefined {
    const { hostname, pathname } = new URL(address);
    return this.#lookups.get(Number(hostname.replace("archive-", "")))?.(pathname);
  }
}
