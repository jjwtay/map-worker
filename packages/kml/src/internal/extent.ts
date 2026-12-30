import type { BoundingBox } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";

/** The box around all that a file has so far. What is hidden only counts when there is nothing else. */
export class Extent {
  #shown: BoundingBox | undefined;
  #hidden: BoundingBox | undefined;

  get box(): BoundingBox | undefined {
    return this.#shown ?? this.#hidden;
  }

  clear(): void {
    [this.#shown, this.#hidden] = [undefined, undefined];
  }

  add(box: BoundingBox | undefined, isShown = true): void {
    if (isShown) {
      this.#shown = union(this.#shown, box);
    } else {
      this.#hidden = union(this.#hidden, box);
    }
  }
}
