import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps } from "./box-index.js";
import { boxOfEdge, type Edge } from "./edges.js";

/** How many edges or smaller branches a branch has. */
const SIZE = 8;

interface Branch {
  readonly box: BoundingBox;
  readonly edges: readonly Edge[];
  readonly branches: readonly Branch[];
}

/** The box around all of the boxes. Without any, nothing touches it. */
export function around(boxes: readonly BoundingBox[]): BoundingBox {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const box of boxes) {
    west = Math.min(west, box[0]);
    south = Math.min(south, box[1]);
    east = Math.max(east, box[2]);
    north = Math.max(north, box[3]);
  }
  return [west, south, east, north];
}

function inGroups<T, U>(items: readonly T[], group: (items: readonly T[]) => U): readonly U[] {
  return Array.from({ length: Math.ceil(items.length / SIZE) }, (_, index) =>
    group(items.slice(index * SIZE, (index + 1) * SIZE)),
  );
}

function has(branch: Branch, box: BoundingBox, test: (edge: Edge) => boolean): boolean {
  return (
    overlaps(branch.box, box) &&
    (branch.edges.some(test) || branch.branches.some((one) => has(one, box, test)))
  );
}

/** Finds the edges near a box. Those that follow each other are near each other, so they share one. */
export class EdgeTree {
  readonly #root: Branch;

  constructor(all: readonly Edge[]) {
    let branches = inGroups(all, (edges): Branch => ({
      box: around(edges.map(boxOfEdge)),
      edges,
      branches: [],
    }));
    while (branches.length > 1) {
      branches = inGroups(branches, (some): Branch => ({
        box: around(some.map(({ box }) => box)),
        edges: [],
        branches: some,
      }));
    }
    this.#root = branches[0] ?? { box: around([]), edges: [], branches: [] };
  }

  /** The box around all of the edges. */
  get box(): BoundingBox {
    return this.#root.box;
  }

  /**
   * Whether an edge in the box passes the test. The test also gets some that are only near the box,
   * and none after the first that passes.
   */
  some(box: BoundingBox, test: (edge: Edge) => boolean): boolean {
    return has(this.#root, box, test);
  }
}
