import { type DrawingView, resolutionOf } from "@map-worker/features/drawing";

/** For how many scales a layout is kept. */
const MOST_SCALES = 40;

export interface Scale extends Pick<DrawingView, "crs"> {
  /** How many units of the map a pixel of the page has. */
  readonly resolution: number;
}

/** Keeps what is worked out once for all images of a scale. */
export class Scales<T> {
  readonly #make: (scale: Scale) => T;
  readonly #kept = new Map<string, T>();

  constructor(make: (scale: Scale) => T) {
    this.#make = make;
  }

  of(view: DrawingView): T {
    const { crs } = view;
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
    const made = this.#make({ crs, resolution });
    this.#kept.set(key, made);
    return made;
  }

  clear(): void {
    this.#kept.clear();
  }
}
