/**
 * Repairs shapes at 180 degrees. In a track over the Pacific, or a system such as one for Alaska or Antarctica, a
 * shape can go on where the longitudes of a map jump from 180 to -180. Without this, it would have
 * lines through the whole map there.
 */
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

/** The same without jumps, so its longitudes can go beyond 180. */
function unrolled(ring: Ring): Ring {
  let turns = 0;
  let last: number | undefined;
  return ring.map(([x, y]) => {
    if (last !== undefined && isJump(last, x)) {
      turns += x < last ? 360 : -360;
    }
    last = x;
    return [x + turns, y];
  });
}

/**
 * A ring around a pole, with that inside. It is cut at 180 degrees, at the edge of the map, and goes
 * along that to the pole.
 */
function withPole(ring: Ring): Ring {
  const pole = ring.reduce((sum, [, y]) => sum + y, 0) < 0 ? -90 : 90;
  let cut = 0;
  let latitude = -pole;
  // It is cut where it is nearest to the pole, so that it does not cross the way there.
  for (const [index, [x, y]] of ring.entries()) {
    const [nextX, nextY] = ring[index + 1] ?? [x, y];
    if (isJump(x, nextX)) {
      const [before, after] = [180 - Math.abs(x), 180 - Math.abs(nextX)];
      const crossing = y + ((nextY - y) * before) / (before + after || 1);
      if (Math.abs(pole - crossing) <= Math.abs(pole - latitude)) {
        [cut, latitude] = [index, crossing];
      }
    }
  }
  // The last position is the first again.
  const open = unrolled([...ring.slice(cut + 1, -1), ...ring.slice(0, cut + 1)]);
  const isEastwards = (open.at(-1)?.[0] ?? 0) > (open[0]?.[0] ?? 0);
  const [start, end] = isEastwards ? [-180, 180] : [180, -180];
  return [
    [start, latitude],
    ...open,
    [end, latitude],
    [end, pole],
    [start, pole],
    [start, latitude],
  ];
}

/** A ring or line, and again on the other side of the map when it goes beyond an edge. */
function placed(part: Ring, isArea: boolean): readonly Ring[] {
  let whole = unrolled(part);
  if (isArea && isJump(whole[0]?.[0] ?? 0, whole.at(-1)?.[0] ?? 0)) {
    whole = withPole(part);
  }
  const shifted = (by: number): Ring => whole.map(([x, y]) => [x + by, y]);
  return [
    whole,
    ...(whole.some(([x]) => x > 180) ? [shifted(-360)] : []),
    ...(whole.some(([x]) => x < -180) ? [shifted(360)] : []),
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
