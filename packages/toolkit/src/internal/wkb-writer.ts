/** Writes WKB that is drawn, with two dimensions. */
import type { PreparedShape } from "./prepare-shape.js";

const HEADER = 5;
const COUNT = 4;
const POSITION = 16;
/** By what a shape is: the type of the whole, and that of its parts when these have a header. */
const CODES = {
  point: { whole: 4, part: 1 },
  line: { whole: 5, part: 2 },
  area: { whole: 3, part: undefined },
} as const;

/** The geometry of several lines, of which there are none. */
export const NO_LINES: Uint8Array = Uint8Array.of(1, CODES.line.whole, 0, 0, 0, 0, 0, 0, 0);

/** Lists of positions that are collected for one geometry. */
export class Lines {
  readonly #positions: number[] = [];
  readonly #starts: number[] = [];

  begin(): void {
    this.#starts.push(this.#positions.length);
  }

  add(x: number, y: number): void {
    this.#positions.push(x, y);
  }

  /** The geometry, or nothing without a line. All rings are of one polygon, and points are single. */
  toWkb(kind: PreparedShape["kind"]): Uint8Array | undefined {
    const [starts, positions] = [this.#starts, this.#positions];
    if (starts.length === 0) {
      return undefined;
    }
    const { whole, part } = CODES[kind];
    const before = (part === undefined ? 0 : HEADER) + (kind === "point" ? 0 : COUNT);
    const size = HEADER + COUNT + starts.length * before + (positions.length / 2) * POSITION;
    const view = new DataView(new ArrayBuffer(size));
    let at = 0;
    const header = (code: number): void => {
      view.setUint8(at, 1);
      view.setUint32(at + 1, code, true);
      at += HEADER;
    };
    const count = (value: number): void => {
      view.setUint32(at, value, true);
      at += COUNT;
    };
    header(whole);
    count(starts.length);
    for (const [index, start] of starts.entries()) {
      const end = starts[index + 1] ?? positions.length;
      if (part !== undefined) {
        header(part);
      }
      if (kind !== "point") {
        count((end - start) / 2);
      }
      for (let from = start; from < end; from += 1) {
        view.setFloat64(at, positions[from] ?? 0, true);
        at += 8;
      }
    }
    return new Uint8Array(view.buffer);
  }
}
