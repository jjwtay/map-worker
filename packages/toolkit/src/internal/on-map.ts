/** Which parts of the shapes of a store are on a map that has an edge. */
import type { MapEdge } from "@mapez/geometry";
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Shape } from "../store-types.js";
import { cutLine, cutRing, type Flat } from "./cutting.js";
import { type MapEnd, mapEndOf } from "./map-end.js";
import { outlineOf } from "./outline.js";
import type { DrawingView } from "./view.js";
import { isArea, isPoint, walkWkb } from "./wkb.js";
import { Lines, NO_LINES } from "./wkb-writer.js";

/** A geometry, and the lines of its outline when that is not all of its rings. */
type Drawable = Pick<Shape, "wkb" | "outline">;

const NOTHING = { point: () => {}, close: () => {} } as const;

/** Whether any line or ring of a geometry goes over the edge of a map, or is beyond it. */
function reachesEnd(wkb: Uint8Array, { isReachedBy }: MapEnd): boolean {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  let isFound = false;
  const add = (x: number, y: number): void => {
    west = x < west ? x : west;
    south = y < south ? y : south;
    east = x > east ? x : east;
    north = y > north ? y : north;
  };
  const end = (): void => {
    const box: BoundingBox = [west, south, east, north];
    isFound ||= west <= east && isReachedBy(box);
    [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  };
  walkWkb(wkb, {
    ...NOTHING,
    begin: (x, y) => {
      end();
      add(x, y);
    },
    lineTo: add,
  });
  end();
  return isFound;
}

/** The lines or rings of a geometry. */
function linesOf(wkb: Uint8Array): readonly Flat[] {
  const lines: number[][] = [];
  walkWkb(wkb, {
    ...NOTHING,
    begin: (x, y) => lines.push([x, y]),
    lineTo: (x, y) => lines.at(-1)?.push(x, y),
  });
  return lines;
}

function written(kind: "area" | "line", parts: readonly Flat[]): Uint8Array | undefined {
  const lines = new Lines();
  for (const part of parts) {
    lines.begin();
    for (let at = 0; at < part.length; at += 2) {
      lines.add(part[at] ?? 0, part[at + 1] ?? 0);
    }
  }
  return lines.toWkb(kind);
}

function boxOf(line: Flat): BoundingBox {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 0; at < line.length; at += 2) {
    const [x, y] = [line[at] ?? 0, line[at + 1] ?? 0];
    [west, east] = [Math.min(west, x), Math.max(east, x)];
    [south, north] = [Math.min(south, y), Math.max(north, y)];
  }
  return [west, south, east, north];
}

/** The lines without any that is no border, since a file only cut an area there. */
const bordersOf = (rings: readonly Flat[]): readonly Flat[] =>
  outlineOf(({ begin, lineTo }) => {
    for (const ring of rings) {
      begin(ring[0] ?? 0, ring[1] ?? 0);
      for (let at = 2; at < ring.length; at += 2) {
        lineTo(ring[at] ?? 0, ring[at + 1] ?? 0);
      }
    }
  })?.map((line) => line.flat()) ?? rings;

function cutShape({ wkb, outline }: Drawable, end: MapEnd): Drawable | undefined {
  const cutAll = (lines: readonly Flat[], cut: typeof cutLine): readonly Flat[] =>
    lines.flatMap((line) => (end.isReachedBy(boxOf(line)) ? cut(line, end.edge) : [line]));
  const lines = linesOf(wkb);
  if (!isArea(wkb)) {
    const parts = written("line", cutAll(lines, cutLine));
    return parts && { wkb: parts };
  }
  const inside = written("area", cutAll(lines, cutRing));
  if (inside === undefined) {
    return undefined;
  }
  // Along the edge of the map is no border.
  const borders = outline === undefined ? bordersOf(lines) : linesOf(outline);
  return { wkb: inside, outline: written("line", cutAll(borders, cutLine)) ?? NO_LINES };
}

/** What was cut already, by the edge and the geometry. A shape of a store is the same in each image. */
const known = new WeakMap<MapEdge, WeakMap<Uint8Array, { readonly part: Drawable | undefined }>>();

/**
 * Makes the function that gives the part of a shape that is on the map of an image, or nothing when
 * there is none. Most shapes are all on it, and stay as they are.
 */
export function partsOnMap(view: DrawingView): (shape: Drawable) => Drawable | undefined {
  const end = mapEndOf(view);
  if (end === undefined) {
    return (shape) => shape;
  }
  const cut = known.get(end.edge) ?? new WeakMap<Uint8Array, { part: Drawable | undefined }>();
  known.set(end.edge, cut);
  return (shape) => {
    const { wkb } = shape;
    const before = cut.get(wkb);
    if (before !== undefined) {
      return before.part;
    }
    // Points have no place beyond the edge, so nothing is drawn there.
    if (isPoint(wkb) || !reachesEnd(wkb, end)) {
      return shape;
    }
    const part = cutShape(shape, end);
    cut.set(wkb, { part });
    return part;
  };
}
