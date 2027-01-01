import type { FeatureGeometry } from "@map-worker/core/plugin";
import { labelPlace } from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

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

type Place = readonly [number, number];

/** The distance to the nearest edge, without anything that makes it faster. */
function roomAt([x, y]: Place, outline: readonly Place[]): number {
  const distances = outline.slice(1).map(([bx, by], index) => {
    const [ax, ay] = outline[index] ?? [0, 0];
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const share = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
    const near = Math.max(0, Math.min(1, share));
    return Math.hypot(x - ax - near * dx, y - ay - near * dy);
  });
  return Math.min(...distances);
}

/** An outline around 0 whose distance from it is up to the angle. */
const around = (count: number, radiusAt: (angle: number) => number): readonly Place[] =>
  Array.from({ length: count + 1 }, (_, index): Place => {
    const angle = ((index % count) / count) * 2 * Math.PI;
    return [radiusAt(angle) * Math.cos(angle), radiusAt(angle) * Math.sin(angle)];
  });

describe("labelPlace for an area with many positions", () => {
  it.each([
    ["a circle, where many places have the same room", around(720, () => 10)],
    ["a star", around(2000, (angle) => 6 + 4 * Math.cos(9 * angle))],
    ["a coast", around(5000, (angle) => 10 + Math.sin(7 * angle) + 0.4 * Math.sin(401 * angle))],
    ["positions that are there twice", around(300, () => 10).flatMap((place) => [place, place])],
    ["one that is just a bit more than a piece", around(66, () => 10)],
  ])("has the places with the most room first, in %s", (_, outline) => {
    const { places } = labelPlace({ type: "Polygon", coordinates: [outline] });
    expect(places.length).toBeGreaterThan(40);
    const rooms = places.map((place) => roomAt(place, outline));
    // Exactly, since a text would move when two places with the same room change their order.
    expect(rooms).toEqual(rooms.toSorted((a, b) => b - a));
    const [[x, y] = [0, 0]] = places;
    expect(Math.hypot(x, y)).toBeLessThan(11);
  });

  it("has places in an outline with very many positions, such as that of a detailed coast", () => {
    const outline = around(200_000, (angle) => 10 + Math.sin(7 * angle));
    const { places, isLine } = labelPlace({ type: "Polygon", coordinates: [outline] });
    expect(isLine).toBe(false);
    const [[x, y] = [Number.NaN, Number.NaN]] = places;
    expect(Math.hypot(x, y)).toBeLessThan(3);
  });
});
