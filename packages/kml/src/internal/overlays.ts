import type { BoundingBox } from "@map-worker/core/plugin";

import type { Overlay } from "./overlay.js";

/** The overlays of a file, by their nodes. */
export class Overlays {
  #all = new Map<number, Overlay>();

  get(node: number): Overlay | undefined {
    return this.#all.get(node);
  }

  set(overlay: Overlay): void {
    this.#all.set(overlay.node, overlay);
  }

  delete(node: number): void {
    this.#all.delete(node);
  }

  /** All of them, the lowest first after `sort`. */
  all(): readonly Overlay[] {
    return [...this.#all.values()];
  }

  sort(): void {
    // The sort is stable, so of those with the same order the first in the file is the lowest.
    this.#all = new Map([...this.#all].toSorted(([, a], [, b]) => a.order - b.order));
  }

  /** Those with something in a box. One that only touches it has nothing there. */
  in([west, south, east, north]: BoundingBox): readonly Overlay[] {
    return this.all().filter(
      ({ bbox }) => bbox[0] < east && bbox[2] > west && bbox[1] < north && bbox[3] > south,
    );
  }
}
