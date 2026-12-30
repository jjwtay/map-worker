import { Proj4Projection } from "@mapez/mapi-proj4";
import {
  type DrawingView,
  northOf,
  pixelsAlong,
  pixelsOf,
  type Position,
  projectionFrom,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

const arctic = projectionFrom(new Proj4Projection("EPSG:5041"));
/** The pole is in the middle, and a pixel has 20 kilometers. */
const ARCTIC: DrawingView = {
  crs: "EPSG:5041",
  projection: arctic,
  bbox: [-3e6, -3e6, 7e6, 7e6],
  width: 500,
  height: 500,
  pixelRatio: 1,
};
const POLE = 250;

/** How far a place is from the nearest edge of a line. */
function distanceTo(line: readonly Position[], [x, y]: Position): number {
  return Math.min(
    ...line.slice(1).map(([bx, by], index) => {
      const [ax, ay] = line[index] ?? [bx, by];
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const share = length === 0 ? 0 : ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length;
      const at = Math.max(0, Math.min(1, share));
      return Math.hypot(x - ax - at * (bx - ax), y - ay - at * (by - ay));
    }),
  );
}

describe("a line between two positions", () => {
  it("is straight on a map where north is up", () => {
    const line: readonly Position[] = [
      [-120, 10],
      [130, 70],
      [0, -20],
    ];
    for (const crs of ["EPSG:3857", "EPSG:4326"]) {
      const view = { ...ARCTIC, crs, projection: undefined, bbox: [-180, -90, 180, 90] as const };
      const toPixel = pixelsOf(view);
      expect(pixelsAlong(view)(line)).toEqual(line.map(([x, y]) => toPixel(x, y)));
    }
  });

  it("follows its parallel around a pole, also once around the world", () => {
    const [, bottom] = pixelsOf(ARCTIC)(0, 60);
    const radius = bottom - POLE;
    expect(radius).toBeGreaterThan(100);
    for (const [from, to] of [
      [-30, 60],
      [-180, 180],
    ] as const) {
      const pixels = pixelsAlong(ARCTIC)([
        [from, 60],
        [to, 60],
      ]);
      for (const [x, y] of pixels) {
        expect(Math.hypot(x - POLE, y - POLE)).toBeCloseTo(radius, 6);
      }
      // As a curve, to a part of a pixel, and with no more positions than that needs.
      const along = Array.from({ length: 200 }, (_, index) =>
        pixelsOf(ARCTIC)(from + ((to - from) * index) / 199, 60),
      );
      expect(Math.max(...along.map((at) => distanceTo(pixels, at)))).toBeLessThan(0.3);
      expect(pixels.length).toBeLessThan(70);
    }
  });

  it("stays as it is along a meridian, which is straight there, and when it is short", () => {
    const along = pixelsAlong(ARCTIC);
    expect(
      along([
        [40, 50],
        [40, 88],
      ]),
    ).toHaveLength(2);
    expect(
      along([
        [40, 50],
        [41, 50],
        [41, 51],
      ]),
    ).toHaveLength(3);
  });

  it("only has more positions where they can be seen", () => {
    // 200 meters around a place on the parallel, which would be 5 million pixels long.
    const [x, y] = arctic.project(20, 60);
    const near: DrawingView = { ...ARCTIC, bbox: [x - 200, y - 200, x + 200, y + 200] };
    const pixels = pixelsAlong(near)([
      [-60, 60],
      [100, 60],
    ]);
    expect(pixels.length).toBeLessThan(60);
    for (const longitude of [19.998, 20, 20.002]) {
      expect(distanceTo(pixels, pixelsOf(near)(longitude, 60))).toBeLessThan(0.3);
    }
  });

  it("is what it was where the map shows nothing", () => {
    const globe = projectionFrom(new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0"));
    const view = { ...ARCTIC, projection: globe, bbox: [-7e6, -7e6, 7e6, 7e6] as const };
    const pixels = pixelsAlong(view)([
      [0, 0],
      [170, 0],
      [0, 10],
    ]);
    expect(pixels[0]).toEqual([250, 250]);
    expect(pixels.length).toBeLessThan(200);
  });
});

describe("the direction of north", () => {
  it("is up on most maps, and away from or to the pole on others", () => {
    expect(northOf({ ...ARCTIC, crs: "EPSG:3857", projection: undefined })(20, 60)).toBe(0);
    const north = northOf(ARCTIC);
    // Greenwich is below the pole there, and 90 degrees east to the right of it.
    expect(north(0, 60)).toBeCloseTo(0, 6);
    expect(north(90, 60)).toBeCloseTo(270, 6);
    expect(north(180, 60)).toBeCloseTo(180, 6);
    expect(north(-90, 60)).toBeCloseTo(90, 6);
    // At the pole itself, it is where the meridian of the longitude comes from.
    expect(north(90, 90)).toBeCloseTo(270, 6);
  });

  it("is up where the map shows nothing", () => {
    const globe = projectionFrom(new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0"));
    expect(northOf({ ...ARCTIC, projection: globe })(170, 0)).toBe(0);
  });
});
