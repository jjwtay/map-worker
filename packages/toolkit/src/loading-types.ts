/** Shared public types of @map-worker/toolkit/loading. */
import type { Fetcher } from "./fetcher-types.js";

/** How to download. There can be one of both. With neither, the browser loads all itself. */
export interface WebOptions {
  /** The address of a proxy, with `{url}` where the link goes. */
  readonly proxy?: string | undefined;
  /** A function of the application that downloads. */
  readonly fetcher?: Fetcher | undefined;
}

/** What to ask a server for. */
export interface Wanted {
  /** Only this part of the file: from which byte, and how many. */
  readonly range?: readonly [offset: number, length: number];
  /**
   * Whether it is one of many parts of a file. The browser does not keep those, since Chromium asks
   * for only one part of an address at a time when it does.
   */
  readonly isPart?: boolean;
  /** Whether to ask the server if there is something newer than in the cache of the browser. */
  readonly isAgain?: boolean;
}

/** How to read a file. */
export interface SourceOptions extends Pick<Wanted, "isAgain"> {
  /**
   * The most bytes that the file can have, unpacked.
   *
   * @defaultValue None: it can have any size.
   */
  readonly maxBytes?: number;
  /** Is told how many more bytes arrived, as they are in the file. */
  readonly onBytes?: (count: number) => void;
  /** Stops it. */
  readonly signal: AbortSignal;
}

/** A file that is being read. */
export interface OpenSource {
  /** How many bytes will arrive, when that is known. */
  readonly total: number | undefined;
  /** The first bytes as they are in the file, at least 4 of them, to find out what it is. */
  readonly start: Uint8Array<ArrayBuffer>;
  /** What the server said about it, when it is from the web. */
  readonly headers: Headers | undefined;
  /** All of it, unpacked. */
  readonly chunks: AsyncGenerator<Uint8Array<ArrayBuffer>, void, undefined>;
}

/** Options of `Redraws`. */
export interface RedrawsOptions {
  /**
   * The longest time between two redraws while there is always more, in milliseconds. It begins
   * with a quarter of a second, and doubles.
   *
   * @defaultValue `1000`
   */
  readonly longestPauseMs?: number;
}
