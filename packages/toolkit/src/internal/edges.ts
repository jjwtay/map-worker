/** Geometries as edges, for exact tests of how two of them lie. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps } from "./boxes.js";
import { sideOf } from "./side.js";
import { isArea, isPoint, walkWkb } from "./wkb.js";

/** A straight line between two positions. A point is one whose ends are the same. */
export interface Edge {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

export interface Position {
  readonly x: number;
  readonly y: number;
}

export interface Edges {
  readonly edges: readonly Edge[];
  /** One position of each point, line and ring. */
  readonly starts: readonly Position[];
  /** Whether the edges have an inside, which is by the even-odd rule. */
  readonly isArea: boolean;
  /** Whether it is one or more points. */
  readonly isPoint: boolean;
}

export function edgesOf(wkb: Uint8Array): Edges {
  const edges: Edge[] = [];
  const starts: Position[] = [];
  let first: Position = { x: 0, y: 0 };
  let last = first;
  const begin = (x: number, y: number): void => {
    first = { x, y };
    last = first;
    starts.push(first);
  };
  const lineTo = (x: number, y: number): void => {
    edges.push({ ax: last.x, ay: last.y, bx: x, by: y });
    last = { x, y };
  };
  walkWkb(wkb, {
    point: (x, y) => {
      begin(x, y);
      lineTo(x, y);
    },
    begin,
    lineTo,
    close: () => {
      if (last.x !== first.x || last.y !== first.y) {
        lineTo(first.x, first.y);
      }
    },
  });
  return { edges, starts, isArea: isArea(wkb), isPoint: isPoint(wkb) };
}

export function boxOfEdge({ ax, ay, bx, by }: Edge): BoundingBox {
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

/** How far a position is from the nearest one of an edge. */
export function distance(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const near = Math.max(0, Math.min(1, share));
  return Math.hypot(x - ax - near * dx, y - ay - near * dy);
}

/** Whether both are on the same side of the edge, and not on its line. */
function isBeside({ ax, ay, bx, by }: Edge, other: Edge): boolean {
  const a = sideOf(ax, ay, bx, by, other.ax, other.ay);
  const b = sideOf(ax, ay, bx, by, other.bx, other.by);
  return (a > 0 && b > 0) || (a < 0 && b < 0);
}

/** Whether two edges have a position in common, which can be an end. */
export function meet(a: Edge, b: Edge): boolean {
  return overlaps(boxOfEdge(a), boxOfEdge(b)) && !isBeside(a, b) && !isBeside(b, a);
}

/** Whether a line from a position to the east crosses the edge. An odd number of edges is inside. */
export function isCrossedFrom({ x, y }: Position, { ax, ay, bx, by }: Edge): boolean {
  if (ay > y === by > y) {
    return false;
  }
  const side = sideOf(ax, ay, bx, by, x, y);
  return by > ay ? side > 0 : side < 0;
}
