/** Makes polygons of the surfaces of a multipatch. Seen from above, they can lie on each other. */
import type { MultiPatchShape } from "@shapefile-ts/parser";

/** Some rings that are one polygon, in one list. */
export interface Rings {
  readonly positions: Float64Array;
  /** The index of the first position of each ring. */
  readonly parts: Uint32Array;
}

/** The corners of the triangles of a strip, or of a fan, by their index. */
function* cornersOf(from: number, to: number, isFan: boolean): Generator<readonly number[]> {
  for (let index = from; index + 2 < to; index += 1) {
    yield [isFan ? from : index, index + 1, index + 2];
  }
}

function joined(rings: readonly Float64Array[]): Rings {
  const positions = new Float64Array(rings.reduce((sum, { length }) => sum + length, 0));
  const parts = new Uint32Array(rings.length);
  let at = 0;
  for (const [index, ring] of rings.entries()) {
    parts[index] = at / 2;
    positions.set(ring, at);
    at += ring.length;
  }
  return { positions, parts };
}

/** Gives one polygon for each surface: a ring with its holes, or the triangles of a part. */
export function surfacesOf({ positions, parts, kinds }: MultiPatchShape): readonly Rings[] {
  const surfaces: Float64Array[][] = [];
  let holes: string | undefined;
  for (const [index, from] of parts.entries()) {
    const to = parts[index + 1] ?? positions.length / 2;
    const kind = kinds[index];
    if (kind === "triangleStrip" || kind === "triangleFan") {
      holes = undefined;
      surfaces.push(
        Array.from(cornersOf(from, to, kind === "triangleFan"), (corners) =>
          Float64Array.from(
            [...corners, corners[0] ?? 0].flatMap((at) => [
              positions[2 * at] ?? Number.NaN,
              positions[2 * at + 1] ?? Number.NaN,
            ]),
          ),
        ),
      );
      continue;
    }
    const ring = positions.subarray(2 * from, 2 * to);
    if (kind === holes) {
      surfaces.at(-1)?.push(ring);
    } else {
      surfaces.push([ring]);
      holes = kind === "outerRing" ? "innerRing" : kind === "firstRing" ? "ring" : undefined;
    }
  }
  return surfaces.filter((rings) => rings.length > 0).map(joined);
}
