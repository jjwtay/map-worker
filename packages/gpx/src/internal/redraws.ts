/** Draws the map again for files that arrive one after another, but not for each of them. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { union } from "./boxes.js";

/** The time between two redraws, in milliseconds. It doubles as long as there is more. */
const FIRST_PAUSE = 250;
const LONGEST_PAUSE = 4000;

export class Redraws {
  readonly #redraw: (area: BoundingBox) => void;
  #area: BoundingBox | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pause = FIRST_PAUSE;

  constructor(redraw: (area: BoundingBox) => void) {
    this.#redraw = redraw;
  }

  /** Something is in an area that was not there before. The first is drawn at once. */
  add(area: BoundingBox | undefined): void {
    this.#area = union(this.#area, area);
    if (this.#timer === undefined) {
      this.now();
    }
  }

  /** Draws what waits for it, such as when nothing more will come. */
  now(): void {
    const area = this.#area;
    if (area === undefined) {
      return;
    }
    this.#area = undefined;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      const isMore = this.#area !== undefined;
      this.#pause = isMore ? Math.min(this.#pause * 2, LONGEST_PAUSE) : FIRST_PAUSE;
      this.now();
    }, this.#pause);
    this.#redraw(area);
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#area = undefined;
  }
}
