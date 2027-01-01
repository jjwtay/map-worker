import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  fromDegrees,
  northOf,
  partsAlong,
  pixelsAlong,
  pixelsOf,
  type Position,
  type Projection,
  projectionFrom,
  SeenArea,
  toDegrees,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

const WORLD: BoundingBox = [-180, -85, 180, 85];
const EUROPE: BoundingBox = [0, 40, 20, 60];
const SIDE: BoundingBox = [-60, -60, 60, 60];

/** All that proj4js knows, but the one for places in space, with where each is for. */
const ALL: Readonly<Record<string, BoundingBox>> = {
  "+proj=aea +lat_1=43 +lat_2=62 +lat_0=30 +lon_0=10": EUROPE,
  "+proj=aeqd +lat_0=50 +lon_0=10": EUROPE,
  "+proj=bonne +lat_1=50 +lon_0=10": EUROPE,
  "+proj=cass +lat_0=50 +lon_0=10": EUROPE,
  "+proj=cea": WORLD,
  "+proj=col_urban +lat_0=4.68048611111111 +lon_0=-74.1465916666667 +x_0=92334.879 +y_0=109320.965 +h_0=2550 +ellps=GRS80":
    [-74.6, 4.2, -73.7, 5.2],
  "+proj=eck6": WORLD,
  "+proj=eqc": WORLD,
  "+proj=eqdc +lat_1=43 +lat_2=62 +lat_0=30 +lon_0=10": EUROPE,
  "+proj=eqearth": WORLD,
  "+proj=etmerc +lon_0=9": EUROPE,
  "+proj=geos +h=35785831 +lon_0=0 +sweep=y": SIDE,
  "+proj=gnom +lat_0=50 +lon_0=10": EUROPE,
  "+proj=krovak +lat_0=49.5 +lon_0=24.83333333333333 +alpha=30.28813972222222 +k=0.9999 +ellps=bessel":
    [12, 47, 23, 51],
  "+proj=labrd +lat_0=-18.9 +lon_0=46.43722916666667 +azi=18.9 +k=0.9995 +x_0=400000 +y_0=800000 +ellps=intl":
    [43, -26, 51, -12],
  "+proj=laea +lat_0=52 +lon_0=10": EUROPE,
  "+proj=lcc +lat_1=43 +lat_2=62 +lat_0=30 +lon_0=10": EUROPE,
  "+proj=longlat": WORLD,
  "+proj=merc": WORLD,
  "+proj=merc +lon_0=150": WORLD,
  "+proj=mill": WORLD,
  "+proj=moll": WORLD,
  "+proj=nzmg +lat_0=-41 +lon_0=173 +x_0=2510000 +y_0=6023150 +ellps=intl": [167, -47, 178, -35],
  "+proj=ob_tran +o_proj=moll +o_lat_p=40 +o_lon_p=0 +lon_0=10 +R=6371000": EUROPE,
  "+proj=omerc +lat_0=50 +lonc=10 +alpha=30 +gamma=30": EUROPE,
  "+proj=ortho +lat_0=50 +lon_0=10": EUROPE,
  "+proj=poly +lat_0=40 +lon_0=10": EUROPE,
  "+proj=qsc +lat_0=0 +lon_0=0": [-44, -40, 44, 40],
  "+proj=robin": WORLD,
  "+proj=sinu": WORLD,
  "+proj=somerc +lat_0=46.95240555555556 +lon_0=7.439583333333333 +x_0=2600000 +y_0=1200000 +ellps=bessel":
    [5, 45, 11, 48],
  "+proj=stere +lat_0=90 +lat_ts=71 +lon_0=0": [-180, 50, 180, 90],
  "+proj=stere +lat_0=-90 +lon_0=0 +k=0.994 +x_0=2000000 +y_0=2000000": [-180, -90, 180, -60],
  "+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 +ellps=bessel": [
    3, 50, 8, 54,
  ],
  "+proj=tmerc +lon_0=9": EUROPE,
  "+proj=tmerc +lon_0=9 +approx": [4, 40, 14, 60],
  "+proj=tpers +h=5500000 +lat_0=50 +lon_0=10": EUROPE,
  "+proj=utm +zone=32": EUROPE,
  "+proj=vandg": WORLD,
  "EPSG:3857": WORLD,
};

/** Numbers from 0 to 1 that are the same in each run. */
function numbers(): () => number {
  let state = 7;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

const isInside = ([x, y]: Position, box: BoundingBox, more = 0): boolean =>
  x >= box[0] - more && x <= box[2] + more && y >= box[1] - more && y <= box[3] + more;

/** How far a place is from the nearest edge of a line. */
function distanceTo(line: readonly Position[], [x, y]: Position): number {
  let nearest = Infinity;
  for (const [index, [bx, by]] of line.entries()) {
    const [ax, ay] = line[index - 1] ?? [bx, by];
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const share = length === 0 ? 0 : ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length;
    const at = Math.max(0, Math.min(1, share));
    nearest = Math.min(nearest, Math.hypot(x - ax - at * (bx - ax), y - ay - at * (by - ay)));
  }
  return nearest;
}

/** Whether a place is inside of some rings, counted together. */
function isIn(rings: readonly (readonly Position[])[], [x, y]: Position): boolean {
  let isInRing = false;
  for (const ring of rings) {
    for (const [index, [bx, by]] of ring.entries()) {
      const [ax, ay] = ring[index - 1] ?? ring.at(-1) ?? [bx, by];
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) {
        isInRing = !isInRing;
      }
    }
  }
  return isInRing;
}

/** Where a map ends, as something to choose places from: also a bit beyond a circle. */
interface Around {
  readonly middle: Position;
  readonly radius: number;
}

function aroundOf(edge: Projection["edge"], area: BoundingBox): Around {
  return edge?.type === "circle"
    ? { middle: [edge.center.lng, edge.center.lat], radius: edge.radius }
    : { middle: [(area[0] + area[2]) / 2, (area[1] + area[3]) / 2], radius: 170 };
}

/** A place on a map or a bit beyond its edge, with a longitude that can be past 180. */
function placeAround(next: () => number, { middle: [x, y], radius }: Around): Position {
  const radians = Math.PI / 180;
  const [far, angle] = [Math.min(179, 1.1 * radius * next()) * radians, 2 * Math.PI * next()];
  const [up, along] = [Math.sin(y * radians), Math.cos(y * radians)];
  const latitude = Math.asin(up * Math.cos(far) + along * Math.sin(far) * Math.cos(angle));
  const beside = Math.atan2(
    Math.sin(angle) * Math.sin(far) * along,
    Math.cos(far) - up * Math.sin(latitude),
  );
  return [x + beside / radians, latitude / radians];
}

/** A ring with many corners, which are at different distances from a place in the middle. */
function star(next: () => number, around: Around): readonly Position[] {
  const [x, y] = placeAround(next, around);
  const size = Math.min(60, around.radius) * (0.2 + 0.8 * next());
  const wide = Math.min(110, size / Math.max(0.1, Math.cos((y * Math.PI) / 180)));
  const corners = Array.from({ length: 24 }, (_, index): Position => {
    const [angle, share] = [(index * Math.PI) / 12, 0.4 + 0.6 * next()];
    const latitude = y + size * share * Math.sin(angle);
    return [x + wide * share * Math.cos(angle), Math.max(-89.5, Math.min(89.5, latitude))];
  });
  return [...corners, ...corners.slice(0, 1)];
}

/** The same place with the longitudes of the turns before and after. */
const inTurns = ([x, y]: Position): readonly Position[] =>
  [-720, -360, 0, 360, 720].map((turn) => [x + turn, y]);

describe.each(Object.entries(ALL))("%s", (definition, area) => {
  const text = definition.includes("+ellps") || definition.includes("+R") ? "" : " +datum=WGS84";
  const projection = projectionFrom(
    new Proj4Projection(definition.startsWith("+") ? definition + text : definition),
  );
  const { project, unproject } = projection;
  const next = numbers();
  const between = (from: number, to: number): number => from + (to - from) * next();
  const placeIn = ([west, south, east, north]: BoundingBox): Position => [
    between(west, east),
    between(south, north),
  ];
  const places = Array.from({ length: 1500 }, () => placeIn(area));
  const points = places.map((place) => project(...place));

  it("goes there and back", () => {
    let furthest = 0;
    for (const [index, [longitude, latitude]] of places.entries()) {
      const [x, y] = points[index] ?? [NaN, NaN];
      const [backX = NaN, backY = NaN] = unproject(x, y) ?? [];
      const far = Math.hypot(
        (backX - longitude) * Math.cos((latitude * Math.PI) / 180),
        backY - latitude,
      );
      furthest = Number.isNaN(far) ? Infinity : Math.max(furthest, far);
    }
    // A meter.
    expect(furthest).toBeLessThan(1e-5);
  });

  it("finds all that is in a box of the map, and in one of degrees", () => {
    const missing: unknown[] = [];
    for (let round = 0; round < 40; round += 1) {
      const [x, y] = project(...placeIn(area));
      const size = 10 ** between(4, 6.5) / projection.meters;
      const box: BoundingBox = [x - size, y - size, x + size * next(), y + size * next()];
      const degrees = toDegrees(projection, box, 0);
      const [a, b] = [placeIn(area), placeIn(area)];
      const asked: BoundingBox = [
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
      ];
      const onMap = fromDegrees(projection, asked, 0);
      for (const [index, place] of places.entries()) {
        const point = points[index] ?? [NaN, NaN];
        if (isInside(point, box) && !isInside(place, degrees, 1e-6)) {
          missing.push({ box, degrees, place });
        }
        if (isInside(place, asked) && !isInside(point, onMap, 1 / projection.meters)) {
          missing.push({ asked, onMap, point });
        }
      }
    }
    expect(missing.slice(0, 3)).toEqual([]);
  });

  it.skipIf(projection.isCylindrical)("follows a line that is straight in degrees", () => {
    let [furthest, most] = [0, 0];
    for (let round = 0; round < 30; round += 1) {
      const [from, to] = [placeIn(area), placeIn(area)];
      const middle = project((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
      // Mostly only a part of the line is in the image.
      const size = 10 ** between(4, 6.8) / projection.meters;
      const [x, y] = middle;
      const bbox: BoundingBox = [x - size, y - size, x + size, y + size];
      const view = { crs: "", projection, bbox, width: 256, height: 256, pixelRatio: 1 };
      const pixels = pixelsAlong(view)([from, to]);
      most = Math.max(most, pixels.length);
      const toPixel = pixelsOf(view);
      for (let index = 0; index <= 400; index += 1) {
        const share = index / 400;
        const place = toPixel(
          from[0] + (to[0] - from[0]) * share,
          from[1] + (to[1] - from[1]) * share,
        );
        if (isInside(place, [0, 0, 256, 256])) {
          furthest = Math.max(furthest, distanceTo(pixels, place));
        }
      }
    }
    // The cube has kinks, and one between two positions that are near each other is not found.
    expect(furthest).toBeLessThan(definition.includes("qsc") ? 1.5 : 0.5);
    expect(most).toBeLessThan(150);
  });

  it("knows where north is", () => {
    let largest = 0;
    for (const [longitude, latitude] of places.slice(0, 200)) {
      const [x, y] = project(longitude, latitude);
      const size = 1e5 / projection.meters;
      const bbox: BoundingBox = [x - size, y - size, x + size, y + size];
      const view = { crs: "", projection, bbox, width: 200, height: 200, pixelRatio: 1 };
      const angle = (northOf(view)(longitude, latitude) * Math.PI) / 180;
      const toPixel = pixelsOf(view);
      const [toX, toY] = toPixel(longitude, latitude + 0.001);
      const [fromX, fromY] = toPixel(longitude, latitude - 0.001);
      const length = Math.hypot(toX - fromX, toY - fromY);
      const [right, down] = [(toX - fromX) / length, (toY - fromY) / length];
      largest = Math.max(largest, Math.hypot(right - Math.sin(angle), down + Math.cos(angle)));
    }
    // Half a degree.
    expect(largest).toBeLessThan(0.01);
  });

  it("knows how small something is that cannot be seen", () => {
    let largest = 0;
    for (let round = 0; round < 40; round += 1) {
      const place = placeIn(area);
      const [x, y] = project(...place);
      const size = 10 ** between(4, 6) / projection.meters;
      const bbox: BoundingBox = [x - size, y - size, x + size, y + size];
      const view = { crs: "", projection, bbox, width: 256, height: 256, pixelRatio: 1 };
      const [across, along] = new SeenArea(view, bbox, 0).half([...place, ...place]);
      const pixel = (2 * size) / 256;
      for (const [right, up] of [
        [across, 0],
        [0, along],
      ] as const) {
        const [toX, toY] = project(place[0] + right, place[1] + up);
        const far = Math.max(Math.abs(toX - x), Math.abs(toY - y)) / pixel;
        largest = Number.isNaN(far) ? Infinity : Math.max(largest, far);
      }
    }
    expect(largest).toBeLessThan(0.75);
    expect(largest).toBeGreaterThan(0.1);
  });

  it.skipIf(projection.edge === undefined)("ends areas and lines at its edge", () => {
    const around = aroundOf(projection.edge, area);
    // All of a round map, so that everything that is wrong is in the image. The others are endless.
    const bbox: BoundingBox =
      projection.edge?.type === "circle"
        ? fromDegrees(projection, [-180, -90, 180, 90], 0)
        : [-2e7, -2e7, 2e7, 2e7];
    const view = { crs: "", projection, bbox, width: 1000, height: 1000, pixelRatio: 1 };
    const toPixel = pixelsOf(view);
    const wrong: unknown[] = [];
    let [seen, inside, cut] = [0, 0, 0];
    for (let round = 0; round < 25; round += 1) {
      const ring = star(next, around);
      const parts = partsAlong(view)(ring, { isRing: true });
      const lines = partsAlong(view)(ring);
      cut += Number(ring.some((place) => !projection.project(...place).every(Number.isFinite)));
      for (const pixel of [...parts, ...lines].flat()) {
        if (!pixel.every(Number.isFinite)) {
          wrong.push({ ring, pixel });
        }
      }
      for (let index = 0; index < 200; index += 1) {
        const place = placeAround(next, around);
        const pixel = toPixel(...place);
        // Not where a border is. The straight parts between two positions are a bit beside it.
        const isNear =
          inTurns(place).some((turned) => distanceTo(ring, turned) < around.radius / 100) ||
          parts.some((part) => distanceTo(part, pixel) < 3);
        if (isInside(pixel, [0, 0, 1000, 1000]) && !isNear) {
          const isExpected = inTurns(place).some((turned) => isIn([ring], turned));
          seen += 1;
          inside += Number(isExpected);
          if (isIn(parts, pixel) !== isExpected) {
            wrong.push({ round, place, pixel, isExpected });
          }
        }
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(seen).toBeGreaterThan(500);
    expect(inside).toBeGreaterThan(100);
    // Beside a meridian, places are on the map too.
    expect(cut).toBeGreaterThan(projection.edge?.type === "circle" ? 0 : -1);
  });
});
