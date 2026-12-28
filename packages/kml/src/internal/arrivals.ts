/** Files and images that arrive one after another, so that the map is not drawn again for each. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { union } from "./geometry.js";

/** The time between two redraws, in milliseconds. It doubles as long as there is more. */
const FIRST_PAUSE = 250;
const LONGEST_PAUSE = 1000;

export class Arrivals {
  readonly #redraw: (area: BoundingBox | undefined) => void;
  #area: BoundingBox | undefined;
  #isAll = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pause = FIRST_PAUSE;
  #isStopped = false;

  /** @param redraw - Draws an area again, or everything without one. */
  constructor(redraw: (area: BoundingBox | undefined) => void) {
    this.#redraw = redraw;
  }

  /** Something new is in an area, or anywhere. The first is drawn at once, and others together. */
  add(area: BoundingBox | undefined): void {
    if (this.#isStopped) {
      return;
    }
    this.#area = union(this.#area, area);
    this.#isAll ||= area === undefined;
    if (this.#timer === undefined) {
      this.#flush();
    }
  }

  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }

  #flush(): void {
    const area = this.#isAll ? undefined : this.#area;
    [this.#area, this.#isAll] = [undefined, false];
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      if (this.#isAll || this.#area !== undefined) {
        this.#pause = Math.min(this.#pause * 2, LONGEST_PAUSE);
        this.#flush();
      } else {
        this.#pause = FIRST_PAUSE;
      }
    }, this.#pause);
    this.#redraw(area);
  }
}
