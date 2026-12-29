/** Draws the map again for what arrives one after another, but not for each of it. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { RedrawsOptions } from "../loading-types.js";
import { union } from "./boxes.js";

/** The time between two redraws, in milliseconds. It doubles as long as there is more. */
const FIRST_PAUSE = 250;
/** The longest time that it waits for a map which is still drawn. */
const LONGEST_DRAWING = 10_000;
/** How often it looks whether the map is drawn. */
const LOOK = 50;

/**
 * Draws the map again when files or images arrive, at once for the first and together for others.
 *
 * @example
 * ```ts
 * const redraws = new Redraws((bbox) => host.invalidate({ layer, bbox, crs: "EPSG:3857" }));
 * redraws.add(boxOfNewShapes);
 * ```
 */
export class Redraws {
  readonly #redraw: (area: BoundingBox | undefined) => void;
  readonly #longestPause: number;
  #area: BoundingBox | undefined;
  #isAll = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pause = FIRST_PAUSE;
  /** When it was drawn again the last time, and when the last image after that was done. */
  #begun = 0;
  #ended = 0;
  #images = 0;
  #isStopped = false;

  /**
   * @param redraw - Draws an area again, or everything without one.
   * @param options - How long to wait at most.
   */
  constructor(
    redraw: (area: BoundingBox | undefined) => void,
    { longestPauseMs = 1000 }: RedrawsOptions = {},
  ) {
    this.#redraw = redraw;
    this.#longestPause = longestPauseMs;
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

  /**
   * An image is being drawn, so the next redraw waits for it.
   *
   * @returns What is to be called at its end.
   */
  drawing(): () => void {
    this.#images += 1;
    return () => {
      this.#images -= 1;
      this.#ended = Date.now();
    };
  }

  /** Draws what waits for it at once, such as when nothing more will come. */
  now(): void {
    if (this.#isWaiting && !this.#isStopped) {
      clearTimeout(this.#timer);
      this.#flush();
    }
  }

  /** Draws nothing any more. */
  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }

  get #isWaiting(): boolean {
    return this.#isAll || this.#area !== undefined;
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
      if (this.#isWaiting) {
        this.#pause = Math.min(this.#pause * 2, this.#longestPause);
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
