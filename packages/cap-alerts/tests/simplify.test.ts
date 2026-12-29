import { describe, expect, it } from "vitest";

import { type Position, type Ring, simplifier } from "../examples/map/zones/simplify.ts";

/** A border that is not straight, from 0, 0 to 0, 10. */
const BORDER: Ring = Array.from({ length: 101 }, (_, index): Position => [
  index % 100 === 0 ? 0 : Math.sin(index) / 20,
  index / 10,
]);
const LEFT: Ring = [...BORDER, [-10, 10], [-10, 0], [0, 0]];
const RIGHT: Ring = [...BORDER.toReversed(), [10, 0], [10, 10], [0, 10]];

const has = (ring: Ring, [x, y]: Position): boolean => ring.some(([a, b]) => a === x && b === y);

/** The positions on the border, each once. */
const onBorder = (ring: Ring) =>
  ring
    .filter(([x]) => Math.abs(x) < 1)
    .map(String)
    .toSorted()
    .filter((at, i, all) => at !== all[i - 1]);

describe("simplifier", () => {
  it("leaves out what makes no difference, and closes the ring", () => {
    const simplify = simplifier([LEFT], 0.2);
    const ring = simplify(LEFT);
    // The corners, and the position where it begins, which is there twice.
    expect(ring.length).toBeLessThanOrEqual(6);
    expect(ring[0]).toEqual(ring.at(-1));
    for (const corner of [
      [0, 0],
      [0, 10],
      [-10, 10],
      [-10, 0],
    ] as const) {
      expect(has(ring, corner)).toBe(true);
    }
  });

  it("keeps the same border in both areas beside it", () => {
    const simplify = simplifier([LEFT, RIGHT], 0.03);
    const [left, right] = [simplify(LEFT), simplify(RIGHT)];
    expect(onBorder(left).length).toBeGreaterThan(4);
    expect(onBorder(left).length).toBeLessThan(101);
    expect(onBorder(right)).toEqual(onBorder(left));
  });

  it("keeps the same ring for a hole and for the area in it", () => {
    const island = [...LEFT.slice(40, -1), ...LEFT.slice(0, 41)].toReversed();
    const simplify = simplifier([LEFT, island], 0.03);
    const positions = (ring: Ring) => [...new Set(simplify(ring).map(String))].toSorted();
    expect(positions(island)).toEqual(positions(LEFT));
  });
});
