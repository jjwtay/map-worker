import type { BoundingBox } from "@map-worker/core/plugin";
import { describe, expect, it } from "vitest";

import { contains } from "../src/internal/boxes.ts";
import { Conversion } from "../src/internal/conversion.ts";
import { polar, sinusoidal } from "./projections.ts";

const WORLD: BoundingBox = [-180, -90, 180, 90];

describe("a conversion of the application", () => {
  it("gives degrees, and no position for what is impossible", () => {
    const conversion = new Conversion(sinusoidal);
    expect(conversion.project(50, 60)[0]).toBeCloseTo(100, 9);
    expect(conversion.hasFailed).toBe(false);
    const broken = new Conversion({
      ...sinusoidal,
      forward: () => {
        throw new TypeError("coordinates must be finite numbers");
      },
    });
    expect(broken.project(1, 2)).toEqual([NaN, NaN]);
    expect(broken.hasFailed).toBe(true);
    // Longitudes are those of the map, however the application counts them.
    const other = new Conversion({ ...sinusoidal, forward: () => [190, 10] });
    expect(other.project(1, 2)).toEqual([-170, 10]);
  });

  it("finds all of a box in degrees, whose edges are curves in the file", () => {
    const { toFile } = new Conversion(sinusoidal).within([-180, -90, 180, 90]);
    const box = toFile([90, -40, 100, 60]);
    // The corners are at most 76 from the middle, and the equator is at 100.
    expect(box && contains(box, [45, -40, 100, 60])).toBe(true);
    expect(box?.[2]).toBeLessThan(105);
  });

  it("does not look where the file has nothing", () => {
    const { bbox, toFile } = new Conversion(sinusoidal).within([10, 10, 20, 20]);
    expect(bbox && contains(bbox, [10.2, 10, 21.2, 20])).toBe(true);
    expect(toFile([-50, 10, -40, 20])).toBeUndefined();
    const all = toFile(WORLD);
    expect(all && contains(all, [10, 10, 20, 20])).toBe(true);
  });

  it("finds the file from far away, where the projection has no positions", () => {
    const near = {
      forward: sinusoidal.forward,
      // As UTM, which is for a few degrees only.
      inverse: ([lon = 0, lat = 0]: readonly number[]): number[] =>
        Math.abs(lon - 9) > 20 || Math.abs(lat) > 80 ? [NaN, NaN] : sinusoidal.inverse([lon, lat]),
    };
    const file: BoundingBox = [8, 47, 9, 48];
    const box = new Conversion(near).within(file).toFile(WORLD);
    expect(box && contains(box, file)).toBe(true);
    // When that is not enough, everything is looked at.
    const none = { forward: sinusoidal.forward, inverse: () => [NaN, NaN] };
    expect(new Conversion(none).within(file).toFile(WORLD)).toEqual([
      -Infinity,
      -Infinity,
      Infinity,
      Infinity,
    ]);
  });

  it("knows a pole in the middle of a file, and 180 degrees", () => {
    const whole = new Conversion(polar).within([-31, -30, 30, 33]);
    expect(whole.bbox?.slice(0, 3)).toEqual([-180, -90, 180]);
    const [south] = [whole.toFile([-180, -90, 180, -85])];
    expect(south && contains(south, [-5, -5, 5, 5])).toBe(true);
    const beside = whole.toFile([170, -70, 180, -65]);
    expect(beside && contains([-1, -26, 6, -18], beside)).toBe(true);
    // This one is on both sides of 180 degrees, but not at the pole.
    const across = new Conversion(polar).within([-2, -25, 2, -20]);
    expect(across.bbox?.[0]).toBe(-180);
    expect(across.bbox?.[2]).toBe(180);
    expect(across.bbox?.[1]).toBeGreaterThan(-75);
    // Here, the positions that are converted are far from each other.
    const wide = new Conversion(polar).within([-89, -8, 85, -1]);
    expect(wide.bbox?.[0]).toBe(-180);
    expect(wide.bbox?.[2]).toBe(180);
    for (const view of [[-180, -70, -179, -66] as const, [179, -70, 180, -66] as const]) {
      expect(across.toFile(view)).toBeDefined();
    }
  });

  it("has no box for a file without one", () => {
    const { bbox, toFile } = new Conversion(sinusoidal).within(undefined);
    expect(bbox).toBeUndefined();
    expect(toFile([0, 0, 1, 1])).toEqual([-Infinity, -Infinity, Infinity, Infinity]);
  });
});
