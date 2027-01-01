import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps } from "./boxes.js";
import { boxOfEdge, distance, type Edge, type Position } from "./edges.js";

/** How many edges or smaller branches a branch has. */
const SIZE = 8;

interface Branch {
  readonly box: BoundingBox;
  readonly edges: readonly Edge[];
  readonly branches: readonly Branch[];
  /** Where it begins and ends, when each edge begins where the last one ended. */
  readonly ends: Ends | undefined;
}

type Ends = readonly [from: Position, to: Position];

/** A position, or the middle of a piece, from which a line goes to the east. */
export interface Ray {
  /** Where the position is, with room for rounding. */
  readonly box: BoundingBox;
  /** Whether a latitude is above it. */
  readonly isUnder: (latitude: number) => boolean;
  /** Whether the line crosses an edge. */
  readonly crosses: (edge: Edge) => boolean;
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

/** The ends of parts that follow each other, or `undefined` when there is a gap. */
function joined(parts: readonly (Ends | undefined)[]): Ends | undefined {
  return parts.reduce((all, part) =>
    all !== undefined && part !== undefined && all[1].x === part[0].x && all[1].y === part[0].y
      ? [all[0], part[1]]
      : undefined,
  );
}

const endsOf = ({ ax, ay, bx, by }: Edge): Ends => [
  { x: ax, y: ay },
  { x: bx, y: by },
];

function has(branch: Branch, box: BoundingBox, test: (edge: Edge) => boolean): boolean {
  return (
    overlaps(branch.box, box) &&
    (branch.edges.some(test) || branch.branches.some((one) => has(one, box, test)))
  );
}

function isOdd({ box, edges, branches, ends }: Branch, ray: Ray): boolean {
  const [west, south, east, north] = ray.box;
  if (box[2] < west || box[1] > north || box[3] < south) {
    return false;
  }
  if (box[0] > east && ends !== undefined) {
    // All of it is to the east, so what counts is only whether it ends on the other side.
    return ray.isUnder(ends[0].y) !== ray.isUnder(ends[1].y);
  }
  let odd = false;
  for (const edge of edges) {
    odd = odd !== ray.crosses(edge);
  }
  for (const branch of branches) {
    odd = odd !== isOdd(branch, ray);
  }
  return odd;
}

/** How far a position is from a box, and 0 inside of it. */
const distanceToBox = ({ x, y }: Position, [west, south, east, north]: BoundingBox): number =>
  Math.hypot(Math.max(west - x, 0, x - east), Math.max(south - y, 0, y - north));

/** The distance to the nearest edge of a branch, or the one that is known when that is less. */
function nearest({ edges, branches }: Branch, position: Position, known: number): number {
  const { x, y } = position;
  let least = known;
  for (const { ax, ay, bx, by } of edges) {
    least = Math.min(least, distance(x, y, ax, ay, bx, by));
  }
  // The nearest branch first, since most of the others are then too far away to be looked at.
  const inOrder = branches
    .map((branch) => ({ branch, far: distanceToBox(position, branch.box) }))
    .toSorted((a, b) => a.far - b.far);
  for (const { branch, far } of inOrder) {
    if (far >= least) {
      break;
    }
    least = nearest(branch, position, least);
  }
  return least;
}

/** Finds the edges near a box. Those that follow each other are near each other, so they share one. */
export class EdgeTree {
  readonly #root: Branch;

  constructor(all: readonly Edge[]) {
    let branches = inGroups(all, (edges): Branch => ({
      box: around(edges.map(boxOfEdge)),
      edges,
      branches: [],
      ends: joined(edges.map(endsOf)),
    }));
    while (branches.length > 1) {
      branches = inGroups(branches, (some): Branch => ({
        box: around(some.map(({ box }) => box)),
        edges: [],
        branches: some,
        ends: joined(some.map(({ ends }) => ends)),
      }));
    }
    this.#root = branches[0] ?? { box: around([]), edges: [], branches: [], ends: undefined };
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

  /** How far a position is from the nearest edge. Without any edge, that is infinite. */
  distanceTo(position: Position): number {
    return nearest(this.#root, position, Infinity);
  }

  /** Whether a line to the east crosses an odd number of edges, so that it begins inside of them. */
  isInside(ray: Ray): boolean {
    return isOdd(this.#root, ray);
  }
}
