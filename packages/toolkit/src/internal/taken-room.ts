/** Knows what is taken of a map, to find out soon whether something has room. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Size } from "../drawing-types.js";

export class TakenRoom {
  readonly #cell: Size;
  /** Boxes, by the squares of the map that they are in. */
  readonly #cells = new Map<string, BoundingBox[]>();

  /** @param cell - The size of the squares in which others are looked for: that of most boxes. */
  constructor(cell: Size) {
    this.#cell = cell;
  }

  add(box: BoundingBox): void {
    for (const key of this.#keysOf(box)) {
      const cell = this.#cells.get(key);
      if (cell === undefined) {
        this.#cells.set(key, [box]);
      } else {
        cell.push(box);
      }
    }
  }

  /** Whether nothing is in a box. What only touches it is not in it. What is not on the map has no room. */
  isFree(box: BoundingBox): boolean {
    if (!box.every(Number.isFinite)) {
      return false;
    }
    const [left, top, right, bottom] = box;
    return this.#keysOf(box).every((key) =>
      (this.#cells.get(key) ?? []).every(
        (other) => other[0] >= right || other[2] <= left || other[1] >= bottom || other[3] <= top,
      ),
    );
  }

  #keysOf(box: BoundingBox): readonly string[] {
    if (!box.every(Number.isFinite)) {
      return [];
    }
    const [left, top, right, bottom] = box;
    const { width, height } = this.#cell;
    const keys: string[] = [];
    for (let column = Math.floor(left / width); column <= Math.floor(right / width); column += 1) {
      for (let row = Math.floor(top / height); row <= Math.floor(bottom / height); row += 1) {
        keys.push(`${column} ${row}`);
      }
    }
    return keys;
  }
}

/** The box of a size around a place. */
export const boxAround = (x: number, y: number, { width, height }: Size): BoundingBox => [
  x - width / 2,
  y - height / 2,
  x + width / 2,
  y + height / 2,
];
