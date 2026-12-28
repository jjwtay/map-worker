import { describe, expect, it } from "vitest";

import { labelPlace } from "../src/internal/label-place.ts";
import type { FeatureGeometry } from "@map-worker/core/plugin";

const ring = (...positions: readonly (readonly [number, number])[]) => [
  ...positions,
  positions[0] ?? [0, 0],
];

/** The best place, and the box. */
function best(geometry: FeatureGeometry) {
  const { places, box } = labelPlace(geometry);
  return { at: places[0] ?? [Number.NaN, Number.NaN], box };
}

describe("labelPlace", () => {
  it("is about the middle of a square", () => {
    const { at, box } = best({
      type: "Polygon",
      coordinates: [ring([0, 0], [10, 0], [10, 10], [0, 10])],
    });
    expect(at[0]).toBeCloseTo(5, 0);
    expect(at[1]).toBeCloseTo(5, 0);
    expect(box).toEqual([0, 0, 10, 10]);
  });

  it("is inside of an area that is bent, and in its wide part", () => {
    // An L, whose middle is outside of it.
    const { at } = best({
      type: "Polygon",
      coordinates: [ring([0, 0], [30, 0], [30, 10], [2, 10], [2, 30], [0, 30])],
    });
    expect(at[1]).toBeGreaterThan(0);
    expect(at[1]).toBeLessThan(10);
  });

  it("is in the largest part of an area that is cut", () => {
    const { at, box } = best({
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
    const { at } = best({
      type: "LineString",
      coordinates: [
        [0, 0],
        [10, 0],
        [10, 2],
      ],
    });
    expect(at).toEqual([6, 0]);
  });

  it("has other places too, all of them inside", () => {
    const { places } = labelPlace({
      type: "Polygon",
      coordinates: [ring([0, 0], [4, 0], [34, 30], [30, 30])],
    });
    expect(places.length).toBeGreaterThan(3);
    for (const [x, y] of places) {
      expect(x).toBeGreaterThan(y);
      expect(x).toBeLessThan(y + 4);
    }
    expect(Math.max(...places.map(([, y]) => y))).toBeGreaterThan(20);
  });

  it("is on the line of an area that is not filled", () => {
    const coordinates = [ring([0, 0], [10, 0], [10, 10], [0, 10])];
    const { places, isLine } = labelPlace({ type: "Polygon", coordinates }, false);
    expect(isLine).toBe(true);
    expect(places[0]).toEqual([10, 10]);
  });
});
