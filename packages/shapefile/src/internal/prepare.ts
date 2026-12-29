/** Cuts shapes into pieces, so that what cannot be seen of them is skipped without looking at it. */
import type { BoundingBox } from "@map-worker/core/plugin";
import type { Shape } from "@shapefile-ts/parser";

import { acrossSeam } from "./seam.js";
import { type Rings, surfacesOf } from "./surfaces.js";

/** How many positions a piece has. The next one begins where it ends. */
export const PIECE = 128;

/** A shape that is ready to be drawn, in degrees. */
export interface Prepared extends Rings {
  /** The number of its record. A multipatch has several shapes with the same. */
  readonly number: number;
  readonly kind: "point" | "line" | "area";
  readonly box: BoundingBox;
  /** The box of each piece of each part, one after the other. Points have none. */
  readonly pieces: Float64Array;
}

/** How many pieces a part has. */
export const piecesOf = (positions: number): number =>
  Math.max(1, Math.ceil((positions - 1) / PIECE));

const isPosition = (x: number | undefined, y: number | undefined): boolean =>
  Number.isFinite(x) && Number.isFinite(y);

/** The same without positions that are not numbers, and without parts that have none left. */
function cleaned(rings: Rings): Rings {
  if (rings.positions.every(Number.isFinite)) {
    return rings;
  }
  const kept: number[] = [];
  const parts: number[] = [];
  for (const [index, from] of rings.parts.entries()) {
    const to = rings.parts[index + 1] ?? rings.positions.length / 2;
    const start = kept.length / 2;
    for (let at = 2 * from; at < 2 * to; at += 2) {
      const [x, y] = [rings.positions[at], rings.positions[at + 1]];
      if (isPosition(x, y)) {
        kept.push(x ?? 0, y ?? 0);
      }
    }
    if (kept.length / 2 > start) {
      parts.push(start);
    }
  }
  return { positions: Float64Array.from(kept), parts: Uint32Array.from(parts) };
}

/** The box around some positions. */
function boxOf(positions: Float64Array, from: number, to: number): BoundingBox {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 2 * from; at < 2 * to; at += 2) {
    const [x, y] = [positions[at] ?? 0, positions[at + 1] ?? 0];
    west = x < west ? x : west;
    south = y < south ? y : south;
    east = x > east ? x : east;
    north = y > north ? y : north;
  }
  return [west, south, east, north];
}

/** The box around some of the boxes in a list. */
export function boxAround(boxes: Float64Array, from: number, to: number): BoundingBox {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 4 * from; at < 4 * to; at += 4) {
    west = Math.min(west, boxes[at] ?? west);
    south = Math.min(south, boxes[at + 1] ?? south);
    east = Math.max(east, boxes[at + 2] ?? east);
    north = Math.max(north, boxes[at + 3] ?? north);
  }
  return [west, south, east, north];
}

function piecesAround({ positions, parts }: Rings): Float64Array {
  const lengths = Array.from(
    parts,
    (from, index) => (parts[index + 1] ?? positions.length / 2) - from,
  );
  const pieces = new Float64Array(4 * lengths.reduce((sum, length) => sum + piecesOf(length), 0));
  let at = 0;
  for (const [index, length] of lengths.entries()) {
    const start = parts[index] ?? 0;
    for (let piece = 0; piece < piecesOf(length); piece += 1) {
      const from = start + piece * PIECE;
      pieces.set(boxOf(positions, from, Math.min(from + PIECE + 1, start + length)), at);
      at += 4;
    }
  }
  return pieces;
}

function prepared(
  number: number,
  kind: Prepared["kind"],
  shape: Rings,
  isConverted: boolean,
): readonly Prepared[] {
  const clean = cleaned(shape);
  const rings = isConverted && kind !== "point" ? acrossSeam(clean, kind === "area") : clean;
  const { positions } = rings;
  if (positions.length === 0) {
    return [];
  }
  const pieces = kind === "point" ? new Float64Array(0) : piecesAround(rings);
  const box =
    kind === "point"
      ? boxOf(positions, 0, positions.length / 2)
      : boxAround(pieces, 0, pieces.length / 4);
  return [{ number, kind, box, pieces, ...rings }];
}

const ONE_PART = Uint32Array.of(0);

/**
 * Gives what to draw for the shape of a record.
 *
 * @param isConverted - Whether it is from another system, in which it can cross 180 degrees.
 */
export function prepare(number: number, shape: Shape, isConverted = false): readonly Prepared[] {
  switch (shape.type) {
    case "point": {
      const positions = Float64Array.of(shape.x, shape.y);
      return prepared(number, "point", { positions, parts: ONE_PART }, isConverted);
    }
    case "multipoint":
      return prepared(
        number,
        "point",
        { positions: shape.positions, parts: ONE_PART },
        isConverted,
      );
    case "polyline":
      return prepared(number, "line", shape, isConverted);
    case "polygon":
      return prepared(number, "area", shape, isConverted);
    case "multipatch":
      return surfacesOf(shape).flatMap((surface) => prepared(number, "area", surface, isConverted));
  }
}
