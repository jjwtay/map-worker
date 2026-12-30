import { Proj4Projection } from "@mapez/mapi-proj4";
import {
  DRAWABLE_CRSS,
  MapSystems,
  type Position,
  projectionFrom,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

const HALF = 20_037_508.342789244;

/** Each with a place, and where the registry of EPSG has it: mostly the middle of the map. */
const SYSTEMS: Readonly<Record<string, readonly [place: Position, at: Position]>> = {
  "EPSG:3395": [
    [180, 0],
    [HALF, 0],
  ],
  "EPSG:3832": [
    [150, 0],
    [0, 0],
  ],
  "EPSG:5041": [
    [0, 90],
    [2e6, 2e6],
  ],
  "EPSG:5042": [
    [0, -90],
    [2e6, 2e6],
  ],
  "EPSG:32661": [
    [0, 90],
    [2e6, 2e6],
  ],
  "EPSG:32761": [
    [0, -90],
    [2e6, 2e6],
  ],
  "EPSG:3413": [
    [-45, 90],
    [0, 0],
  ],
  "EPSG:3031": [
    [0, -90],
    [0, 0],
  ],
  "EPSG:3995": [
    [0, 90],
    [0, 0],
  ],
  "EPSG:32633": [
    [15, 0],
    [5e5, 0],
  ],
  "EPSG:32733": [
    [15, 0],
    [5e5, 1e7],
  ],
  "EPSG:5070": [
    [-96, 23],
    [0, 0],
  ],
  "EPSG:3978": [
    [-95, 49],
    [0, 0],
  ],
  "EPSG:3035": [
    [10, 52],
    [4_321_000, 3_210_000],
  ],
};

describe("the systems that an application can name without a definition", () => {
  it.each(Object.entries(SYSTEMS))("has %s where it should be", (crs, [place, at]) => {
    const { project, unproject, meters } = projectionFrom(new Proj4Projection(crs));
    const [x, y] = project(...place);
    expect(Math.hypot(x - at[0], y - at[1])).toBeLessThan(0.01);
    expect(unproject(x, y)?.[1]).toBeCloseTo(place[1], 6);
    expect(meters).toBe(1);
  });

  it("are those of the layers, beside what is built in", () => {
    const crs = Object.keys(SYSTEMS);
    const systems = new MapSystems({ projections: (code) => new Proj4Projection(code), crs });
    expect(systems.names).toEqual([...DRAWABLE_CRSS, ...crs]);
  });
});
