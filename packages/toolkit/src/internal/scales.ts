import type { Scale } from "../drawing-types.js";
import { type DrawingView, resolutionOf } from "./view.js";

/** For how many scales a layout is kept. */
const MOST_SCALES = 40;

/** Keeps what is worked out once for all images of a scale, such as which symbols have room. */
export class Scales<T> {
  readonly #make: (scale: Scale) => T;
  readonly #kept = new Map<string, T>();

  constructor(make: (scale: Scale) => T) {
    this.#make = make;
  }

  /** Gives what belongs to the scale of a view, and works it out the first time. */
  of(view: DrawingView): T {
    const { crs, projection } = view;
    // The images beside each other can differ in the last digits.
    const resolution = Number(resolutionOf(view).toPrecision(6));
    const key = `${crs} ${resolution}`;
    const before = this.#kept.get(key);
    if (before !== undefined) {
      return before;
    }
    if (this.#kept.size >= MOST_SCALES) {
      this.#kept.clear();
    }
    const made = this.#make({ crs, projection, resolution });
    this.#kept.set(key, made);
    return made;
  }

  /** Forgets all of it, such as when there are other reports. */
  clear(): void {
    this.#kept.clear();
  }
}
