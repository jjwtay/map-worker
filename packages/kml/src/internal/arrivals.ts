/** Files and images that arrive one after another, so that the map is not drawn again for each. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { union } from "./geometry.js";

/** The time between two redraws, in milliseconds. It doubles as long as there is more. */
const FIRST_PAUSE = 250;
const LONGEST_PAUSE = 1000;
/** The longest time that it waits for a map which is still drawn. */
const LONGEST_DRAWING = 10_000;
/** How often it looks whether the map is drawn. */
const LOOK = 50;

export class Arrivals {
  readonly #redraw: (area: BoundingBox | undefined) => void;
  #area: BoundingBox | undefined;
  #isAll = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pause = FIRST_PAUSE;
  /** When it was drawn again the last time, and when the last image after that was done. */
  #begun = 0;
  #ended = 0;
  #images = 0;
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

  /** An image is being drawn. Gives what is to be called at its end. */
  drawing(): () => void {
    this.#images += 1;
    return () => {
      this.#images -= 1;
      this.#ended = Date.now();
    };
  }

  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }

  #flush(): void {
    const area = this.#isAll ? undefined : this.#area;
    [this.#area, this.#isAll] = [undefined, false];
    this.#begun = Date.now();
    this.#ended = this.#begun;
    this.#wait(this.#pause);
    this.#redraw(area);
  }

  #wait(milliseconds: number): void {
    this.#timer = setTimeout(() => {
      const left = this.#left();
      if (left > 0) {
        this.#wait(left);
        return;
      }
      this.#timer = undefined;
      if (this.#isAll || this.#area !== undefined) {
        this.#pause = Math.min(this.#pause * 2, LONGEST_PAUSE);
        this.#flush();
      } else {
        this.#pause = FIRST_PAUSE;
      }
    }, milliseconds);
  }

  /** How long to wait still, so that loading gets as much time as drawing took. */
  #left(): number {
    const now = Date.now();
    const most = this.#begun + LONGEST_DRAWING - now;
    const wanted = this.#images > 0 ? LOOK : 2 * this.#ended - this.#begun - now;
    return Math.min(wanted, most);
  }
}
