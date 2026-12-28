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
  readonly #lookups: ((link: string) => ZipEntry | undefined)[] = [];

  /** Adds an archive, and gives the address of a file in it. */
  add({ path, entries }: Archive): string {
    const number = this.#lookups.length;
    this.#lookups.push(archiveLookup("", entries));
    const parts = path.replaceAll("\\", "/").split("/").map(encodeURIComponent);
    return `http://archive-${number}/${parts.join("/")}`;
  }

  /** Whether an address is one of an archive, and not of the web. */
  static has(address: string): boolean {
    return /^archive-\d+$/.test(URL.parse(address)?.hostname ?? "");
  }

  find(address: string): ZipEntry | undefined {
    const { hostname, pathname } = new URL(address);
    return this.#lookups[Number(hostname.replace("archive-", ""))]?.(pathname);
  }
}
