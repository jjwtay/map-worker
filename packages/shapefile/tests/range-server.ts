/** A server that answers range requests, in place of `fetch`. */
import { vi } from "vitest";

export interface Served {
  bytes: Uint8Array;
  /** What says that the file is another one. */
  modified?: string;
}

export interface Asked {
  readonly url: string;
  readonly range: string | undefined;
  readonly bytes: number;
}

/** What came with a request, whatever kind of headers it has. */
const rangeOf = (init: RequestInit | undefined): string | undefined =>
  new Headers(init?.headers).get("Range") ?? undefined;

/**
 * @param files - By the end of their address.
 * @param hasRanges - Whether it can give parts.
 * @param wait - Is waited for before each answer.
 */
export function serveRanges(
  files: Readonly<Record<string, Served | undefined>>,
  {
    hasRanges = true,
    wait = async () => {},
  }: { hasRanges?: boolean; wait?: (url: string) => Promise<void> } = {},
): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (address: URL | string, init?: RequestInit) => {
    const url = `${address}`;
    await wait(url);
    init?.signal?.throwIfAborted();
    const file = files[url.slice(url.lastIndexOf("/") + 1)];
    const range = rangeOf(init);
    if (file === undefined) {
      asked.push({ url, range, bytes: 0 });
      return new Response("", { status: 404 });
    }
    const { bytes, modified = "Mon, 28 Dec 2026 10:00:00 GMT" } = file;
    const headers = { "Last-Modified": modified };
    const [, from = 0, to = 0] = /^bytes=(\d+)-(\d+)$/.exec(range ?? "")?.map(Number) ?? [];
    if (range === undefined || !hasRanges) {
      asked.push({ url, range, bytes: bytes.length });
      return new Response(bytes.slice(), { headers });
    }
    if (from >= bytes.length) {
      asked.push({ url, range, bytes: 0 });
      return new Response("", { status: 416, headers });
    }
    const part = bytes.slice(from, to + 1);
    asked.push({ url, range, bytes: part.length });
    // It does not tell other sites the length of the file.
    return new Response(part, { status: 206, headers });
  });
  return asked;
}

/** The names of the files that were asked for, each as often as it was. */
export const namesOf = (asked: readonly Asked[]): readonly string[] =>
  asked.map(({ url }) => url.slice(url.lastIndexOf("/") + 1)).toSorted();
