import type { BoundingBox } from "@map-worker/core/plugin";
import { OutdatedAreas } from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

const DEGREE = 20_037_508.342789244 / 180;
const viewOf = (west: number, east: number, crs = "EPSG:3857") => {
  const bbox: BoundingBox = [west * DEGREE, -5 * DEGREE, east * DEGREE, 5 * DEGREE];
  return { crs, bbox, width: 100, height: 100, pixelRatio: 1 };
};
/** The longitudes of each area. */
const degrees = (areas: ReturnType<OutdatedAreas["of"]>) =>
  areas.map(({ bbox = [] }) =>
    [bbox[0], bbox[2]].map((x = NaN) => Math.round((x / DEGREE) * 10) / 10),
  );

describe("what a change makes outdated", () => {
  it("is where it is on the map of the web, with the room of the coarsest image", () => {
    const areas = new OutdatedAreas();
    expect(degrees(areas.of([10, 0, 20, 5], 8))).toEqual([[10, 20]]);
    // A pixel has a tenth of a degree, and then a fifth.
    areas.drawn(viewOf(0, 10));
    expect(degrees(areas.of([10, 0, 20, 5], 5))).toEqual([[9.5, 20.5]]);
    areas.drawn(viewOf(0, 20));
    areas.drawn(viewOf(0, 10));
    const [area, ...others] = areas.of([10, 0, 20, 5], 5);
    expect([area?.crs, others]).toEqual(["EPSG:3857", []]);
    expect(degrees(areas.of([10, 0, 20, 5], 5))).toEqual([[9, 21]]);
  });

  it("is also in the other copies of the world that were drawn", () => {
    const areas = new OutdatedAreas();
    areas.drawn(viewOf(170, 190));
    expect(degrees(areas.of([-178, 0, -176, 5], 0))).toEqual([
      [-178, -176],
      [182, 184],
    ]);
    expect(degrees(areas.of([10, 0, 20, 5], 0))).toEqual([[10, 20]]);
    areas.drawn(viewOf(-190, -170));
    expect(degrees(areas.of([175, 0, 176, 5], 0))).toEqual([
      [-185, -184],
      [175, 176],
    ]);
  });

  it("does not count images in other systems, which are all outdated", () => {
    const areas = new OutdatedAreas();
    areas.drawn({ ...viewOf(0, 90), crs: "EPSG:4326" });
    expect(degrees(areas.of([10, 0, 20, 5], 5))).toEqual([[10, 20]]);
  });
});
