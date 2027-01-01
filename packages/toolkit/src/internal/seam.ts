/**
 * Repairs shapes at 180 degrees. In a track over the Pacific, or a system such as one for Alaska or Antarctica, a
 * shape can go on where the longitudes of a map jump from 180 to -180. Without this, it would have
 * lines through the whole map there.
 */
import { aroundPoles, unwrapRings } from "@mapez/geometry";

import type { ShapePositions } from "./shape-positions.js";

type Ring = readonly (readonly [x: number, y: number])[];

const isJump = (from: number, to: number): boolean => Math.abs(to - from) > 180;

function hasJump({ positions, parts }: ShapePositions): boolean {
  const starts = new Set(parts);
  for (let at = 1; at < positions.length / 2; at += 1) {
    if (isJump(positions[2 * at - 2] ?? 0, positions[2 * at] ?? 0) && !starts.has(at)) {
      return true;
    }
  }
  return false;
}

const positionsOf = (all: Float64Array): Ring =>
  Array.from({ length: all.length / 2 }, (_, at) => [all[2 * at] ?? 0, all[2 * at + 1] ?? 0]);

const shifted = (ring: Ring, by: number): Ring => ring.map(([x, y]) => [x + by, y]);

/** The same without jumps, so its longitudes can go beyond 180. One around a pole has that inside. */
function unrolled(part: Ring, isArea: boolean): Ring {
  const ringEnds = [part.length];
  const lngLats = unwrapRings({ lngLats: part.flat(), ringEnds });
  const around = isArea ? aroundPoles({ lngLats, ringEnds }) : undefined;
  if (around === undefined) {
    return positionsOf(lngLats);
  }
  // It is as wide as the map, and can be beside it.
  const ring = positionsOf(around.lngLats);
  const west = ring.reduce((least, [x]) => Math.min(least, x), Infinity);
  return shifted(ring, -360 * Math.round((west + 180) / 360));
}

/** A ring or line, and again on the other side of the map when it goes beyond an edge. */
function placed(part: Ring, isArea: boolean): readonly Ring[] {
  const whole = unrolled(part, isArea);
  return [
    whole,
    ...(whole.some(([x]) => x > 180) ? [shifted(whole, -360)] : []),
    ...(whole.some(([x]) => x < -180) ? [shifted(whole, 360)] : []),
  ];
}

/** @param isArea - Whether the parts are rings, and not lines. */
export function acrossSeam(rings: ShapePositions, isArea: boolean): ShapePositions {
  if (!hasJump(rings)) {
    return rings;
  }
  const { positions, parts } = rings;
  const all = Array.from(parts, (from, index): Ring => {
    const to = parts[index + 1] ?? positions.length / 2;
    return Array.from({ length: to - from }, (_, i) => [
      positions[2 * (from + i)] ?? 0,
      positions[2 * (from + i) + 1] ?? 0,
    ]);
  }).flatMap((part) => placed(part, isArea));
  let at = 0;
  const starts = all.map((part) => {
    const start = at;
    at += part.length;
    return start;
  });
  return { positions: Float64Array.from(all.flat(2)), parts: Uint32Array.from(starts) };
}
