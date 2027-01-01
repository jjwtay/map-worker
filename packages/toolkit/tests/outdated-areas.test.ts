import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  OutdatedAreas,
  projectionFrom,
  projectionOf,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

const DEGREE = 20_037_508.342789244 / 180;
const viewOf = (west: number, east: number, crs = "EPSG:3857"): DrawingView => {
  const bbox: BoundingBox = [west * DEGREE, -5 * DEGREE, east * DEGREE, 5 * DEGREE];
  return { crs, bbox, width: 100, height: 100, pixelRatio: 1 };
};
const with4 = (crs: string, bbox: BoundingBox, definition = crs): DrawingView => ({
  crs,
  projection: projectionFrom(new Proj4Projection(definition)),
  bbox,
  width: 100,
  height: 100,
  pixelRatio: 1,
});
const ARCTIC = with4("EPSG:5041", [-2e6, -2e6, 6e6, 6e6]);
/** The longitudes of each area in web mercator. */
const degrees = ({ areas = [] }: ReturnType<OutdatedAreas["of"]>) =>
  areas
    .filter(({ crs }) => crs === "EPSG:3857")
    .map(({ bbox }) => [bbox[0], bbox[2]].map((x) => Math.round((x / DEGREE) * 10) / 10));

describe("what a change makes outdated", () => {
  it("is where it is on the map, with the room of the coarsest image", () => {
    const areas = new OutdatedAreas();
    // A pixel has a tenth of a degree, and then a fifth.
    areas.drawn(viewOf(0, 10));
    expect(degrees(areas.of([10, 0, 20, 5], 5))).toEqual([[9.5, 20.5]]);
    areas.drawn(viewOf(0, 20));
    areas.drawn(viewOf(0, 10));
    expect(degrees(areas.of([10, 0, 20, 5], 5))).toEqual([[9, 21]]);
  });

  it("is all of the layer when no image was drawn", () => {
    expect(new OutdatedAreas().of([10, 0, 20, 5], 8)).toEqual({});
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

  it("has an area for each system that was drawn, in its own units", () => {
    const areas = new OutdatedAreas();
    areas.drawn({ ...viewOf(0, 10), crs: "EPSG:4326", bbox: [0, 0, 10, 10] });
    areas.drawn(viewOf(0, 20));
    areas.drawn(ARCTIC);
    const { areas: found = [] } = areas.of([88, 69, 92, 71], 5);
    expect(found.map(({ crs }) => crs)).toEqual(["EPSG:4326", "EPSG:3857", "EPSG:5041"]);
    const [degreesOnly, , arctic] = found.map(({ bbox }) => bbox);
    expect(degreesOnly).toEqual([87.5, 68.5, 92.5, 71.5]);
    // 80 kilometers in a pixel, and the place is to the right of the pole.
    const [x, y] = projectionOf(ARCTIC).project(90, 70);
    const [west = 0, south = 0, east = 0, north = 0] = arctic ?? [];
    for (const side of [x - west, east - x]) {
      expect(side).toBeGreaterThan(400_000 + 110_000);
      expect(side).toBeLessThan(400_000 + 130_000);
    }
    for (const side of [y - south, north - y]) {
      expect(side).toBeGreaterThan(400_000 + 80_000);
      expect(side).toBeLessThan(400_000 + 100_000);
    }
  });

  it("repeats with the world on every map that does so", () => {
    const areas = new OutdatedAreas();
    // The Pacific is in the middle, from 60 degrees west of 180 to 60 degrees east of it.
    const pacific = with4(
      "EPSG:3832",
      [-30 * DEGREE, 0, 90 * DEGREE, 120 * DEGREE],
      "+proj=merc +lon_0=150 +datum=WGS84",
    );
    areas.drawn(pacific);
    const { areas: found = [] } = areas.of([-170, 10, -160, 20], 0);
    expect(found.map(({ bbox }) => Math.round(bbox[0] / DEGREE))).toContain(40);
    expect(found.every(({ crs }) => crs === "EPSG:3832")).toBe(true);
  });

  it("leaves out a system that cannot show the place, so that all of it is outdated", () => {
    const areas = new OutdatedAreas();
    const globe = with4("globe", [-6e6, -6e6, 6e6, 6e6], "+proj=ortho +lat_0=0 +lon_0=0");
    const given = new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0");
    // It does not say where its map ends.
    const projection = projectionFrom({
      worldWidth: undefined,
      project: (place) => given.project(place),
      unproject: (point) => given.unproject(point),
    });
    areas.drawn({ ...globe, projection });
    expect(areas.of([170, 0, 175, 5], 0)).toEqual({});
    areas.drawn(viewOf(0, 20));
    expect(degrees(areas.of([170, 0, 175, 5], 0))).toEqual([[170, 175]]);
    expect(areas.of([170, 0, 175, 5], 0).areas).toHaveLength(1);
  });

  it("has all of a map that ends before the place, and only that", () => {
    const areas = new OutdatedAreas();
    areas.drawn(with4("globe", [-6e6, -6e6, 6e6, 6e6], "+proj=ortho +lat_0=0 +lon_0=0"));
    areas.drawn(viewOf(0, 20));
    const { areas: found = [] } = areas.of([170, 0, 175, 5], 0);
    expect(found.map(({ crs }) => crs)).toEqual(["globe", "EPSG:3857"]);
    const [west = 0, south = 0, east = 0, north = 0] = found[0]?.bbox ?? [];
    expect(Math.max(west, south)).toBeLessThan(-6.37e6);
    expect(Math.min(east, north)).toBeGreaterThan(6.37e6);
  });
});
