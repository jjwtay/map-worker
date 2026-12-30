/** Downloads the files of a layer, and counts what comes. */
import type { Web } from "@map-worker/toolkit/loading";
import type { ReadRange } from "@shapefile-ts/parser";

import { type FindOptions, TooLarge } from "./file-types.js";
import { loadWhole, openRemote } from "./remote-file.js";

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

export class Downloads {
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
