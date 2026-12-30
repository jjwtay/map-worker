import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import type { MapProjection } from "@map-worker/toolkit";
import { projectionFrom } from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

import { contains } from "../src/internal/boxes.ts";
import { Conversion } from "../src/internal/conversion.ts";
import { polar, sinusoidal } from "./projections.ts";

const WORLD: BoundingBox = [-180, -90, 180, 90];

const conversionOf = (projection: MapProjection): Conversion =>
  new Conversion(projectionFrom(projection));

describe("a projection of the application", () => {
  it("gives degrees, and no position for what is impossible", () => {
    const conversion = conversionOf(sinusoidal);
    expect(conversion.project(50, 60)[0]).toBeCloseTo(100, 9);
    expect(conversion.hasFailed).toBe(false);
    const broken = conversionOf({ ...sinusoidal, unproject: () => undefined });
    expect(broken.project(1, 2)).toEqual([NaN, NaN]);
    expect(broken.hasFailed).toBe(true);
    // Longitudes are those of the map, however the application counts them.
    const other = conversionOf({ ...sinusoidal, unproject: () => ({ lng: 190, lat: 10 }) });
    expect(other.project(1, 2)).toEqual([-170, 10]);
  });

  it("finds all of a box in degrees, whose edges are curves in the file", () => {
    const { toFile } = conversionOf(sinusoidal).within([-180, -90, 180, 90]);
    const box = toFile([90, -40, 100, 60]);
    // The corners are at most 76 from the middle, and the equator is at 100.
    expect(box && contains(box, [45, -40, 100, 60])).toBe(true);
    expect(box?.[2]).toBeLessThan(105);
  });

  it("does not look where the file has nothing", () => {
    const { bbox, toFile } = conversionOf(sinusoidal).within([10, 10, 20, 20]);
    expect(bbox && contains(bbox, [10.2, 10, 21.2, 20])).toBe(true);
    expect(toFile([-50, 10, -40, 20])).toBeUndefined();
    const all = toFile(WORLD);
    expect(all && contains(all, [10, 10, 20, 20])).toBe(true);
  });

  it("finds the file from far away, where the projection has no positions", () => {
    const near: MapProjection = {
      ...sinusoidal,
      // As UTM, which is for a few degrees only.
      project: ({ lng, lat }) =>
        Math.abs(lng - 9) > 20 || Math.abs(lat) > 80
          ? { x: NaN, y: NaN }
          : sinusoidal.project({ lng, lat }),
    };
    const file: BoundingBox = [8, 47, 9, 48];
    const box = conversionOf(near).within(file).toFile(WORLD);
    expect(box && contains(box, file)).toBe(true);
    // When that is not enough, everything is looked at.
    const none: MapProjection = { ...sinusoidal, project: () => ({ x: NaN, y: NaN }) };
    expect(conversionOf(none).within(file).toFile(WORLD)).toEqual([
      -Infinity,
      -Infinity,
      Infinity,
      Infinity,
    ]);
  });

  it("knows a pole in the middle of a file, and 180 degrees", () => {
    const whole = conversionOf(polar).within([-31, -30, 30, 33]);
    expect(whole.bbox?.slice(0, 3)).toEqual([-180, -90, 180]);
    const [south] = [whole.toFile([-180, -90, 180, -85])];
    expect(south && contains(south, [-5, -5, 5, 5])).toBe(true);
    const beside = whole.toFile([170, -70, 180, -65]);
    expect(beside && contains([-1, -26, 6, -18], beside)).toBe(true);
    // This one is on both sides of 180 degrees, but not at the pole.
    const across = conversionOf(polar).within([-2, -25, 2, -20]);
    expect(across.bbox?.[0]).toBe(-180);
    expect(across.bbox?.[2]).toBe(180);
    expect(across.bbox?.[1]).toBeGreaterThan(-75);
    // Here, the positions that are converted are far from each other.
    const wide = conversionOf(polar).within([-89, -8, 85, -1]);
    expect(wide.bbox?.[0]).toBe(-180);
    expect(wide.bbox?.[2]).toBe(180);
    for (const view of [[-180, -70, -179, -66] as const, [179, -70, 180, -66] as const]) {
      expect(across.toFile(view)).toBeDefined();
    }
  });

  it("has no box for a file without one", () => {
    const { bbox, toFile } = conversionOf(sinusoidal).within(undefined);
    expect(bbox).toBeUndefined();
    expect(toFile([0, 0, 1, 1])).toEqual([-Infinity, -Infinity, Infinity, Infinity]);
  });
});

describe("a projection of MapEZ", () => {
  const HALF = Math.PI * 6_378_137;

  it("leaves a position at 180 degrees on its side", () => {
    const mercator = conversionOf(new Proj4Projection("+proj=merc +datum=WGS84"));
    expect(mercator.project(HALF, 0)[0]).toBe(180);
    expect(mercator.project(-HALF, 0)[0]).toBe(-180);
    expect(mercator.project(HALF - 1000, 0)[0]).toBeCloseTo(179.991, 3);
    const { bbox } = mercator.within([-HALF, 0, HALF, HALF]);
    expect(bbox?.slice(0, 3)).toEqual([-180, 0, 180]);
  });

  it("finds what is on both sides of 180 degrees in a file with the Pacific in the middle", () => {
    const pacific = conversionOf(new Proj4Projection("+proj=merc +lon_0=150 +datum=WGS84"));
    const degree = HALF / 180;
    expect(pacific.project(0, 0)[0]).toBeCloseTo(150, 9);
    expect(pacific.project(50 * degree, 0)[0]).toBeCloseTo(-160, 9);
    const { bbox, toFile } = pacific.within([-10 * degree, 0, 60 * degree, 30 * degree]);
    expect([bbox?.[0], bbox?.[2]]).toEqual([-180, 180]);
    // Those of 170 to 180 degrees, and of -170 to -160.
    const [left, , right] = toFile([170, 1, 180, 2]) ?? [];
    expect([left, right].map((x = NaN) => Math.round(x / degree))).toEqual([20, 30]);
    const [from, , to] = toFile([-170, 1, -160, 2]) ?? [];
    expect([from, to].map((x = NaN) => Math.round(x / degree))).toEqual([40, 50]);
    expect(toFile([-100, 1, 100, 2])).toBeUndefined();
  });
});
