import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import type { MapProjection, Projections } from "@map-worker/toolkit";
import {
  DRAWABLE_CRSS,
  fromDegrees,
  pixelsAlong,
  type Position,
  prepareShape,
  type Projection,
  projectionFrom,
  projectionOf,
  SeenArea,
  toDegrees,
  visibleShape,
  walkWkb,
} from "@map-worker/toolkit/drawing";
import { describe, expect, expectTypeOf, it } from "vitest";

const from = (definition: string): Projection => projectionFrom(new Proj4Projection(definition));
/** That of nautical charts, whose code proj4js does not know. */
const MERCATOR = "+proj=merc +datum=WGS84";
/** The north pole is in the middle, at 2,000,000 and 2,000,000. */
const ARCTIC = "EPSG:5041";
const POLE = 2_000_000;
const WORLD = [-180, -90, 180, 90];
const EVERYWHERE = [-Infinity, -Infinity, Infinity, Infinity];

const contains = (a: BoundingBox, b: readonly number[]): boolean =>
  a[0] <= Number(b[0]) && a[1] <= Number(b[1]) && a[2] >= Number(b[2]) && a[3] >= Number(b[3]);

describe("projections that are built in", () => {
  it.each(DRAWABLE_CRSS)("go to %s and back, also into the next copy of the world", (crs) => {
    const { project, unproject } = projectionOf({ crs });
    for (const [longitude, latitude] of [
      [8.5, 47.3],
      [190, -33],
    ] as const) {
      const [x, y] = unproject(...project(longitude, latitude)) ?? [];
      expect(x).toBeCloseTo(longitude, 9);
      expect(y).toBeCloseTo(latitude, 9);
    }
  });

  it("are asked for by the CRS of a view", () => {
    expect(() => projectionOf({ crs: ARCTIC })).toThrow('"EPSG:5041" is not possible');
    const projection = from(ARCTIC);
    expect(projectionOf({ crs: ARCTIC, projection })).toBe(projection);
  });
});

describe("projectionFrom", () => {
  it("takes the projections of MapEZ as they are", () => {
    expectTypeOf<Proj4Projection>().toExtend<MapProjection>();
    expectTypeOf<(definition: string) => Proj4Projection>().toExtend<Projections>();
  });

  it("gives the same as what is built in", () => {
    const [ours, theirs] = [projectionOf({ crs: "EPSG:3857" }), from("EPSG:3857")];
    const positions: readonly Position[] = [
      [8.5, 47.3],
      [190, -33],
      [-180, 0],
      [180, 0],
    ];
    for (const position of positions) {
      const [x = 0, y = 0] = theirs.project(...position);
      const [ourX, ourY] = ours.project(...position);
      expect([x, y]).toEqual([expect.closeTo(ourX, 5), expect.closeTo(ourY, 5)]);
    }
    for (const box of [
      [8, 47, 9, 48],
      [170, -10, 190, 10],
    ] as const) {
      const there = fromDegrees(theirs, box, 1000);
      expect(there).toEqual(fromDegrees(ours, box, 1000).map((value) => expect.closeTo(value, 5)));
      expect(toDegrees(theirs, there, -1000)).toEqual(box.map((value) => expect.closeTo(value, 9)));
    }
    expect([ours.isCylindrical, theirs.isCylindrical]).toEqual([true, true]);
  });

  it("knows the Mercator of nautical charts, on an ellipsoid", () => {
    const mercator = from(MERCATOR);
    expect(mercator.isCylindrical).toBe(true);
    const [x, y] = mercator.project(8.5, 47.3);
    expect([x, y]).toEqual([expect.closeTo(946_215.7, 0), expect.closeTo(5_962_000, -4)]);
    // The poles are infinitely far away, and this is far outside of every map.
    expect(mercator.project(0, 90)[1]).toBeGreaterThan(4e7);
    expect(Number.isFinite(mercator.project(0, -90)[1])).toBe(true);
  });

  it.each([150, 180, -180, -90])("goes on past the edges of a map around %d degrees", (middle) => {
    const pacific = from(`+proj=merc +lon_0=${middle} +datum=WGS84`);
    const degree = (2 * Math.PI * 6_378_137) / 360;
    expect(pacific.isCylindrical).toBe(true);
    for (const longitude of [-180, -100, -30, 0, 100, 180, 200, 330]) {
      const [x, y] = pacific.project(longitude, 10);
      expect(x - pacific.project(0, 0)[0]).toBeCloseTo(longitude * degree, 3);
      expect(pacific.unproject(x, y)?.[0]).toBeCloseTo(longitude, 9);
    }
    const [greenwich] = pacific.project(0, 0);
    const box = [greenwich - 100 * degree, 0, greenwich + 50 * degree, 1e6] as const;
    expect(toDegrees(pacific, box, 0).slice(0, 3)).toEqual([
      expect.closeTo(-100, 9),
      expect.closeTo(0, 9),
      expect.closeTo(50, 9),
    ]);
  });

  it("refuses what is no projection, as plain JavaScript can give it", () => {
    const wrong = { forward: () => [] } as unknown as MapProjection;
    expect(() => projectionFrom(wrong)).toThrow("needs the functions project and unproject");
  });

  it("has a unit of a meter or a degree, unless something else is said", () => {
    expect(from(ARCTIC).meters).toBe(1);
    expect(from("+proj=longlat +datum=NAD27").meters).toBeCloseTo(111_319.49, 2);
    // As in many systems of the USA.
    expect(from("+proj=utm +zone=10 +datum=NAD83 +units=us-ft").meters).toBeCloseTo(0.3048006, 7);
    const given: MapProjection = new Proj4Projection(ARCTIC);
    const inFeet = projectionFrom({
      worldWidth: undefined,
      metersPerUnit: 0.3048,
      project: (place) => given.project(place),
      unproject: (point) => given.unproject(point),
    });
    expect(inFeet.meters).toBe(0.3048);
  });
});

describe("a map of a pole", () => {
  const arctic = from(ARCTIC);

  it("has x and y that depend on both, the longitude and the latitude", () => {
    expect(arctic.isCylindrical).toBe(false);
    const [x, y] = arctic.project(90, 80);
    expect(x).toBeGreaterThan(POLE + 1_000_000);
    expect(y).toBeCloseTo(POLE, 3);
    const [longitude, latitude] = arctic.unproject(x, y) ?? [];
    expect(longitude).toBeCloseTo(90, 9);
    expect(latitude).toBeCloseTo(80, 9);
  });

  it("shows all longitudes around the pole", () => {
    const [west, south, east, north] = toDegrees(
      arctic,
      [POLE - 1e6, POLE - 1e6, POLE + 2e6, POLE + 1e6],
      0,
    );
    expect([west, east, north]).toEqual([-180, 180, 90]);
    // The corners are the furthest from the pole: 2,236 kilometers.
    expect(south).toBeGreaterThan(68);
    expect(south).toBeLessThan(70.1);
  });

  it("has a box on both sides of 180 degrees where only that line is in it", () => {
    // Opposite of Greenwich, which is down.
    const box = toDegrees(arctic, [POLE - 1e5, POLE + 1e6, POLE + 1e5, POLE + 2e6], 0);
    expect([box[0], box[2]]).toEqual([-180, 180]);
    expect(box[3]).toBeLessThan(82);
    // In a wide and flat box beside the pole, the places that are tried are far from each other.
    const flat = toDegrees(arctic, [POLE - 8.9e6, POLE + 1e5, POLE + 8.5e6, POLE + 8e5], 0);
    expect([flat[0], flat[2]]).toEqual([-180, 180]);
    const beside = toDegrees(arctic, [POLE + 1e6, POLE - 1e5, POLE + 2e6, POLE + 1e5], 0);
    expect(beside[0]).toBeGreaterThan(80);
    expect(beside[2]).toBeLessThan(100);
  });

  it("finds all that is in a box of degrees, whose edges are curves", () => {
    const box = fromDegrees(arctic, [-180, 80, 180, 90], 0);
    const [x] = arctic.project(90, 80);
    const radius = x - POLE;
    expect(contains(box, [POLE - radius, POLE - radius, POLE + radius, POLE + radius])).toBe(true);
    expect(box[2]).toBeLessThan(POLE + 1.05 * radius);
  });

  it("draws less of a line with many positions, and none further off than a pixel", () => {
    const positions = Float64Array.from({ length: 40_002 }, (_, i) =>
      i % 2 === 0 ? -170 + (i / 40_002) * 340 : 75 + 3 * Math.sin(i / 700),
    );
    const track = prepareShape("line", { positions, parts: Uint32Array.of(0) });
    const bbox = [POLE, POLE - 1e6, POLE + 2e6, POLE + 1e6] as const;
    const view = { crs: ARCTIC, projection: arctic, bbox, width: 200, height: 200, pixelRatio: 1 };
    const { wkb } = (track && visibleShape(track, new SeenArea(view, bbox, 0))) ?? {};
    const kept: (readonly number[])[] = [];
    const keep = (longitude: number, latitude: number): void => {
      kept.push(arctic.project(longitude, latitude));
    };
    walkWkb(wkb ?? new Uint8Array(), { point: keep, begin: keep, lineTo: keep, close: () => {} });
    expect(kept.length).toBeLessThan(3000);
    const pixel = 2e6 / 200;
    let furthest = 0;
    for (let i = 0; i < positions.length; i += 2) {
      const [x, y] = arctic.project(positions[i] ?? 0, positions[i + 1] ?? 0);
      if (x > bbox[0] && x < bbox[2] && y > bbox[1] && y < bbox[3]) {
        const near = kept.map(([a = 0, b = 0]) => Math.hypot(a - x, b - y));
        furthest = Math.max(furthest, Math.min(...near));
      }
    }
    expect(furthest).toBeLessThan(pixel);
  });
});

describe("a line around a pole", () => {
  const antarctic = from("EPSG:5042");
  /** Along 60 degrees, all around, and then along the edge of the degrees to the pole and back. */
  const around = Array.from({ length: 129 }, (_, i): Position => [-180 + (360 * i) / 128, -60]);
  const ring: readonly Position[] = [...around, [180, -90], [-180, -90], [-180, -60]];
  const land = prepareShape("area", {
    positions: Float64Array.from(ring.flat()),
    parts: Uint32Array.of(0),
  });

  /** Whether a pixel is in what is drawn of the land, by how often a line to the left crosses it. */
  function isLand(bbox: BoundingBox, [i, j]: Position): boolean {
    const view = { crs: "EPSG:5042", projection: antarctic, bbox };
    const image = { ...view, width: 100, height: 100, pixelRatio: 1 };
    const { wkb } = (land && visibleShape(land, new SeenArea(image, bbox, 0))) ?? {};
    if (wkb === undefined) {
      return false;
    }
    // There is only one ring, whose lines are straight in degrees.
    const positions: Position[] = [];
    const add = (x: number, y: number) => positions.push([x, y]);
    walkWkb(wkb, { point: add, begin: add, lineTo: add, close: () => {} });
    const pixels = pixelsAlong(image)(positions);
    let isInside = false;
    for (const [index, [x, y]] of pixels.entries()) {
      const [lastX, lastY] = pixels[index - 1] ?? [x, y];
      if (y > j !== lastY > j && i > lastX + ((x - lastX) * (j - lastY)) / (y - lastY)) {
        isInside = !isInside;
      }
    }
    return isInside;
  }

  it("still has the pole in it when all of the line is outside of the image", () => {
    const near: BoundingBox = [POLE - 1e6, POLE - 1e6, POLE + 1e6, POLE + 1e6];
    for (const pixel of [
      [20.3, 20.3],
      [80.3, 20.3],
      [20.3, 80.3],
      [80.3, 80.3],
    ] as const) {
      expect(isLand(near, pixel)).toBe(true);
    }
    const beside: BoundingBox = [POLE + 5e6, POLE - 1e6, POLE + 7e6, POLE + 1e6];
    expect(isLand(beside, [50.3, 50.3])).toBe(false);
  });
});

describe("a map with room beside the earth", () => {
  const mollweide = from("+proj=moll +datum=WGS84");

  it("has no position there, and then looks everywhere", () => {
    expect(mollweide.unproject(17_000_000, 8_000_000)).toBeUndefined();
    expect(toDegrees(mollweide, [15e6, 7e6, 18e6, 9e6], 0)).toEqual(WORLD);
  });

  it("goes on in the next copy of the world", () => {
    const [x, y] = mollweide.project(190, 60);
    expect(x).toBeGreaterThan(mollweide.project(180, 0)[0]);
    expect(mollweide.unproject(x, y)?.[0]).toBeCloseTo(190, 6);
    expect(mollweide.project(180, 89)[0]).toBeGreaterThan(0);
    const [west, , east] = toDegrees(mollweide, [35e6, -1e6, 37e6, 1e6], 0);
    expect([west > 340, east < 375]).toEqual([true, true]);
  });

  it.each([0, 150, -90])("has positions at both edges with %d degrees in the middle", (middle) => {
    const map = from(`+proj=moll +lon_0=${middle} +datum=WGS84`);
    for (const longitude of [middle - 180, middle + 180]) {
      const [x, y] = map.project(longitude, 40);
      const [back, latitude] = map.unproject(x, y) ?? [];
      // Both edges are the same meridian, and it can be found as the one or the other.
      expect(Math.abs((((back ?? NaN) - longitude + 540) % 360) - 180)).toBeLessThan(1e-6);
      expect(latitude).toBeCloseTo(40, 6);
    }
  });

  it("looks everywhere for a box that it cannot show", () => {
    // One of an application, which does not say where its map ends.
    const given = new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0 +datum=WGS84");
    const globe = projectionFrom({
      worldWidth: undefined,
      project: (place) => given.project(place),
      unproject: (point) => given.unproject(point),
    });
    expect(globe.edge).toBeUndefined();
    expect(globe.project(180, 0).every(Number.isFinite)).toBe(false);
    expect(fromDegrees(globe, [80, -10, 100, 10], 0)).toEqual(EVERYWHERE);
    expect(toDegrees(globe, [6e6, 6e6, 7e6, 7e6], 0)).toEqual(WORLD);
  });
});
