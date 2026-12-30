import type { ShapefileReport } from "@shapefile-ts/parser";

/** What is usual, and no problem: files that are not needed, and guesses that are mostly right. */
const USUAL: ReadonlySet<string> = new Set(["missingIndex", "guessedEncoding", "missingMemos"]);

/** Tells what is wrong with a file. The same can be found twice, since the table is opened twice. */
export class Problems {
  readonly #found = new Set<string>();

  readonly onReport = ({ reason, file, record, offset }: ShapefileReport): void => {
    if (!USUAL.has(reason)) {
      this.#found.add([reason, file, record, offset].join(" "));
    }
  };

  get count(): number {
    return this.#found.size;
  }
}
