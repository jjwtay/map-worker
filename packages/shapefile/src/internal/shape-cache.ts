/** The shapes of a large file that were read so far. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { overlaps } from "@map-worker/toolkit/drawing";

import { contains } from "./boxes.js";
import type { Budget } from "./budget.js";
import type { Prepared } from "./prepare.js";

/** About what a shape needs besides its positions. */
const OVERHEAD = 400;
/** How many areas to remember. Looking at more of them takes longer than to ask the index. */
const MOST_AREAS = 50;

interface Entry {
  /** Nothing for a record without a shape. It is known, so it is not read again. */
  readonly shapes: readonly Prepared[];
  readonly bytes: number;
  used: number;
}

export class ShapeCache {
  readonly #budget: Budget;
  readonly #entries = new Map<number, Entry>();
  /** Boxes of which all shapes are here. */
  #areas: BoundingBox[] = [];
  #bytes = 0;
  /** Whether something is being read that relies on what is here. */
  isBusy = false;

  constructor(budget: Budget) {
    this.#budget = budget;
    budget.add(this);
  }

  get bytes(): number {
    return this.#bytes;
  }

  *entries(): Generator<{
    readonly number: number;
    readonly bytes: number;
    readonly used: number;
  }> {
    for (const [number, { bytes, used }] of this.#entries) {
      yield { number, bytes, used };
    }
  }

  has(number: number): boolean {
    return this.#entries.has(number);
  }

  add(number: number, shapes: readonly Prepared[]): void {
    const bytes = shapes.reduce(
      (sum, { positions, pieces }) => sum + positions.byteLength + pieces.byteLength,
      OVERHEAD,
    );
    this.delete(number);
    this.#entries.set(number, { shapes, bytes, used: this.#budget.now() });
    this.#bytes += bytes;
  }

  delete(number: number): void {
    const entry = this.#entries.get(number);
    if (entry !== undefined) {
      this.#entries.delete(number);
      this.#bytes -= entry.bytes;
      this.#areas = [];
    }
  }

  /** Says that all shapes in a box are here now. */
  complete(box: BoundingBox): void {
    this.#areas = [box, ...this.#areas.filter((one) => !contains(box, one))].slice(0, MOST_AREAS);
  }

  isComplete(box: BoundingBox): boolean {
    return this.#areas.some((area) => contains(area, box));
  }

  /** The shapes that are here and touch the box, in the order of the file. */
  near(box: BoundingBox): readonly Prepared[] {
    const now = this.#budget.now();
    const found: Prepared[] = [];
    for (const entry of this.#entries.values()) {
      for (const shape of entry.shapes) {
        if (overlaps(shape.box, box)) {
          entry.used = now;
          found.push(shape);
        }
      }
    }
    return found.toSorted((a, b) => a.number - b.number);
  }
}
