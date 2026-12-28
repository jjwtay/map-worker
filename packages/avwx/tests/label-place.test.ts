import { describe, expect, it } from "vitest";

import { labelPlace } from "../src/internal/label-place.ts";

const ring = (...positions: readonly (readonly [number, number])[]) => [
  ...positions,
  positions[0] ?? [0, 0],
];

describe("labelPlace", () => {
  it("is about the middle of a square", () => {
    const { at, box } = labelPlace({
      type: "Polygon",
      coordinates: [ring([0, 0], [10, 0], [10, 10], [0, 10])],
    });
    expect(at[0]).toBeCloseTo(5, 0);
    expect(at[1]).toBeCloseTo(5, 0);
    expect(box).toEqual([0, 0, 10, 10]);
  });

  it("is inside of an area that is bent, and in its wide part", () => {
    // An L, whose middle is outside of it.
    const { at } = labelPlace({
      type: "Polygon",
      coordinates: [ring([0, 0], [30, 0], [30, 10], [2, 10], [2, 30], [0, 30])],
    });
    expect(at[1]).toBeGreaterThan(0);
    expect(at[1]).toBeLessThan(10);
  });

  it("is in the largest part of an area that is cut", () => {
    const { at, box } = labelPlace({
      type: "MultiPolygon",
      coordinates: [
        [ring([-180, 0], [-179, 0], [-179, 10], [-180, 10])],
        [ring([160, 0], [180, 0], [180, 10], [160, 10])],
      ],
    });
    expect(at[0]).toBeGreaterThan(160);
    expect(box).toEqual([160, 0, 180, 10]);
  });

  it("is on a line, half of the way", () => {
    const { at } = labelPlace({
      type: "LineString",
      coordinates: [
        [0, 0],
        [10, 0],
        [10, 2],
      ],
    });
    expect(at).toEqual([6, 0]);
  });
});
