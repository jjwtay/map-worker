/** A large shapefile for tests: small circles with many positions, in a grid from 0,0 to 20,20. */
import type { RecordInput } from "@shapefile-ts/parser";

const SIDE = 40;
const POSITIONS = 250;
/** How many records there are. They have about 6 MB. */
export const LARGE_COUNT = SIDE * SIDE;

export function largeRecords(): readonly RecordInput[] {
  return Array.from({ length: LARGE_COUNT }, (_, i) => {
    const [x, y] = [(i % SIDE) / 2 + 0.25, Math.floor(i / SIDE) / 2 + 0.25];
    const ring = Array.from({ length: POSITIONS }, (_unused, k) => {
      const angle = (-2 * Math.PI * (k % (POSITIONS - 1))) / (POSITIONS - 1);
      return [x + 0.2 * Math.cos(angle), y + 0.2 * Math.sin(angle)];
    }).flat();
    return {
      shape: { type: "polygon", positions: Float64Array.from(ring), parts: Uint32Array.of(0) },
      attributes: { NAME: `Circle ${i + 1}` },
    };
  });
}
