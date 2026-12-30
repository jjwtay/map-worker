/** Cuts shapes into pieces, so that what cannot be seen of them is skipped without looking at it. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { outlineOf, reachesCut } from "./outline.js";
import { acrossSeam } from "./seam.js";
import type { ShapePositions } from "./shape-positions.js";

/** How many positions a piece has. The next one begins where it ends. */
export const PIECE = 128;

/** A shape that is ready to be drawn, as {@link prepareShape} gives it. */
export interface PreparedShape extends ShapePositions {
  /** Whether its positions are points, or lines, or the rings of areas. */
  readonly kind: "point" | "line" | "area";
  /** The box around all of it. */
  readonly box: BoundingBox;
  /** The box of each piece of 128 positions of each part, one after the other. Points have none. */
  readonly pieces: Float64Array;
  /** Whether it crosses 180 degrees, so that parts of it are there again on the other side. */
  readonly hasCopies?: boolean;
  /** The lines of its outline, when it is not all around an area, as where a file cut it at 180 degrees. */
  readonly outline?: PreparedShape;
}

/** How many pieces a part has. */
export const piecesOf = (positions: number): number =>
  Math.max(1, Math.ceil((positions - 1) / PIECE));

const isPosition = (x: number | undefined, y: number | undefined): boolean =>
  Number.isFinite(x) && Number.isFinite(y);

/** The same without positions that are not numbers, and without parts that have none left. */
function cleaned(rings: ShapePositions): ShapePositions {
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

function piecesAround({ positions, parts }: ShapePositions): Float64Array {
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

/** The outline of an area, when it is not all of its rings. */
function outlineIn({ positions, parts }: ShapePositions): ShapePositions | undefined {
  const lines = outlineOf(({ begin, lineTo }) => {
    for (const [index, from] of parts.entries()) {
      const to = parts[index + 1] ?? positions.length / 2;
      begin(positions[2 * from] ?? 0, positions[2 * from + 1] ?? 0);
      for (let at = 2 * from + 2; at < 2 * to; at += 2) {
        lineTo(positions[at] ?? 0, positions[at + 1] ?? 0);
      }
    }
  });
  let at = 0;
  const starts = lines?.map((line) => {
    const start = at;
    at += line.length;
    return start;
  });
  return (
    lines && { positions: Float64Array.from(lines.flat(2)), parts: Uint32Array.from(starts ?? []) }
  );
}

/** Options of {@link prepareShape}. */
export interface PrepareShapeOptions {
  /**
   * Whether a step of more than 180 degrees of longitude is one across the 180th meridian, as in a
   * track over the Pacific. The shape is then drawn on both sides of the map, and an area around a pole
   * has it inside. Without this, the step is a line through the whole map.
   *
   * @defaultValue `false`
   */
  readonly canCrossSeam?: boolean;
}

/**
 * Makes a shape ready for {@link visibleShape}: it notes the box of each 128 positions, so that those
 * that cannot be seen are skipped without looking at them. Do it once for each shape, when it is read.
 *
 * Positions that are not numbers are left out, and so are lines and rings without positions.
 *
 * @param kind - What the positions are. The last position of a ring is its first one again.
 * @returns The shape, or `undefined` when nothing is left of it. It can share the lists that it was
 * given, so do not change them later.
 *
 * @example
 * ```ts
 * const positions = Float64Array.of(8.5, 47.3, 8.6, 47.4, 8.8, 47.4);
 * const track = prepareShape("line", { positions, parts: Uint32Array.of(0) }, { canCrossSeam: true });
 * ```
 */
export function prepareShape(
  kind: PreparedShape["kind"],
  shape: ShapePositions,
  { canCrossSeam = false }: PrepareShapeOptions = {},
): PreparedShape | undefined {
  const clean = cleaned(shape);
  const rings = canCrossSeam && kind !== "point" ? acrossSeam(clean, kind === "area") : clean;
  const { positions, parts } = rings;
  if (positions.length === 0) {
    return undefined;
  }
  const pieces = kind === "point" ? new Float64Array(0) : piecesAround(rings);
  const box =
    kind === "point"
      ? boxOf(positions, 0, positions.length / 2)
      : boxAround(pieces, 0, pieces.length / 4);
  const isCut = kind === "area" && reachesCut(box) && outlineIn(rings) !== undefined;
  // From the shape as it was, so that what was added at 180 degrees is not in it.
  const outline = isCut
    ? prepareShape("line", outlineIn(clean) ?? clean, { canCrossSeam })
    : undefined;
  return {
    kind,
    box,
    pieces,
    positions,
    parts,
    ...(rings !== clean && { hasCopies: true }),
    ...(outline !== undefined && { outline }),
  };
}
