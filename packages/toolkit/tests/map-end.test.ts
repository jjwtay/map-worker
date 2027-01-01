import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  fromDegrees,
  OutdatedAreas,
  partsAlong,
  pixelsOf,
  type Position,
  placeLabels,
  projectionFrom,
  SeenArea,
  toDegrees,
} from "@map-worker/toolkit/drawing";
import type { MapProjection } from "@map-worker/toolkit";
import { describe, expect, it, vi } from "vitest";

/** Half of the earth, with 40 degrees north and 40 west in the middle. */
const GLOBE = projectionFrom(
  new Proj4Projection("+proj=ortho +lat_0=40 +lon_0=-40 +datum=WGS84 +units=m"),
);
const UTM = projectionFrom(new Proj4Projection("EPSG:32633"));
const POLE = projectionFrom(new Proj4Projection("EPSG:5041"));
/** The USA. It ends at the meridian of 84 degrees east. */
const CONIC = projectionFrom(new Proj4Projection("EPSG:5070"));
/** Only right up to 14 degrees around New Zealand, which is near 180 degrees. */
const NARROW = projectionFrom(
  new Proj4Projection(
    "+proj=nzmg +lat_0=-41 +lon_0=173 +x_0=2510000 +y_0=6023150 +ellps=intl +units=m",
  ),
);

const viewOf = (projection: typeof GLOBE, bbox: BoundingBox): DrawingView => ({
  crs: "",
  projection,
  bbox,
  width: 200,
  height: 200,
  pixelRatio: 1,
});
const EARTH = 6_400_000;
const ALL_OF_IT = viewOf(GLOBE, [-EARTH, -EARTH, EARTH, EARTH]);
const isFinite = (position: Position): boolean => position.every(Number.isFinite);

/** Places for a text. */
const spotsAt = (...places: readonly Position[]) =>
  places.map((place) => ({ at: place, x: 0, y: 0 }));
/** How many pixels a place in an image is from the middle. */
const fromMiddle = ([x, y]: Position): number => Math.hypot(x - 100, y - 100);

describe("the edge of a map", () => {
  it("is that of its projection, and there is none on a map that repeats the world", () => {
    expect(GLOBE.edge).toMatchObject({ type: "circle", center: { lng: -40, lat: 40 } });
    expect(CONIC.edge).toEqual({ type: "meridian", longitude: 84 });
    expect(projectionFrom(new Proj4Projection("EPSG:3395")).edge).toBeUndefined();
    expect(projectionFrom(new Proj4Projection("+proj=moll +datum=WGS84")).edge).toBeUndefined();
  });

  it("is only asked for when it is needed, and once", () => {
    const edge = vi.fn(
      () => ({ type: "circle", center: { lng: 0, lat: 90 }, radius: 30 }) as const,
    );
    const given: MapProjection = {
      worldWidth: undefined,
      project: ({ lat, lng }) => ({ x: (90 - lat) * Math.sin(lng), y: (90 - lat) * Math.cos(lng) }),
      unproject: () => undefined,
      get edge() {
        return edge();
      },
    };
    const projection = projectionFrom(given);
    expect(edge).not.toHaveBeenCalled();
    expect(isFinite(projection.project(0, 61))).toBe(true);
    expect(isFinite(projection.project(0, 59))).toBe(false);
    expect(edge).toHaveBeenCalledTimes(1);
  });

  it("has no places beyond it, where proj4 has wrong ones", () => {
    // Java is on the other side of the earth. UTM would put it somewhere else, as if it could be seen.
    expect(isFinite(UTM.project(15, 50))).toBe(true);
    expect(isFinite(UTM.project(-165, -10))).toBe(false);
    expect(isFinite(POLE.project(0, -60))).toBe(true);
    expect(isFinite(POLE.project(0, -75))).toBe(false);
    // The corner of an image that shows all of the earth.
    expect(GLOBE.unproject(6e6, 6e6)).toBeUndefined();
    // On a conic map, all places are there.
    expect(isFinite(CONIC.project(84, 10))).toBe(true);
    expect(isFinite(CONIC.project(100, 10))).toBe(true);
  });

  it("limits the boxes of an image that shows more, and of features that reach further", () => {
    const [west, south, east, north] = toDegrees(NARROW, [1e6, 4e6, 4e6, 8e6], 0);
    // It is around 180 degrees, and so on both sides.
    expect([west, east]).toEqual([-180, 180]);
    expect(south).toBeGreaterThan(-56);
    expect(south).toBeLessThan(-54);
    expect(north).toBeLessThan(-26);
    expect(north).toBeGreaterThan(-28);

    const world: BoundingBox = [-180, -90, 180, 90];
    const box = fromDegrees(GLOBE, world, 0);
    for (const [index, side] of [-1, -1, 1, 1].entries()) {
      expect(box[index]).toBeCloseTo(side * 6.378e6 * 1.02, -6);
      expect(Math.abs(box[index] ?? 0)).toBeGreaterThan(6.37e6);
    }
  });

  it("knows which images a change makes outdated that reaches over it", () => {
    const areas = new OutdatedAreas();
    areas.drawn(ALL_OF_IT);
    const { areas: [area] = [] } = areas.of([-80, 0, 100, 10], 0);
    expect(area?.bbox.every(Number.isFinite)).toBe(true);
  });

  it("has no texts beyond it, and takes a place on this side when there is one", () => {
    const label = {
      text: "Sea",
      color: "black",
      size: { width: 20, height: 10 },
    };
    const spots = placeLabels(
      [
        { ...label, id: "beyond", spots: spotsAt([140, -40]) },
        { ...label, id: "both", spots: spotsAt([140, -40], [-40, 40]) },
      ],
      { crs: "", projection: GLOBE, resolution: 64_000 },
    );
    expect([...spots.keys()]).toEqual(["both"]);
    expect(spots.get("both")?.at).toEqual([-40, 40]);
  });
});

describe("how small something is that cannot be seen", () => {
  it.each([
    ["a globe", ALL_OF_IT],
    ["all of a UTM map", viewOf(UTM, [-1.5e7, -1.2e7, 1.6e7, 1.8e7])],
    ["a globe with only its edge in the image", viewOf(GLOBE, [4e6, 2e6, 6.4e6, 4.4e6])],
  ])("is known on %s, where most parallels go over the edge", (_, view) => {
    const area = new SeenArea(view, view.bbox, 0);
    const toPixel = pixelsOf(view);
    let [largest, count, known] = [0, 0, 0];
    for (let latitude = -88; latitude <= 88; latitude += 4) {
      for (let longitude = -178; longitude < 180; longitude += 4) {
        const [x, y] = toPixel(longitude, latitude);
        if (x >= 0 && y >= 0 && x <= 200 && y <= 200) {
          const [across, along] = area.half([longitude, latitude, longitude, latitude]);
          count += 1;
          known += Number(across > 0 && along > 0);
          for (const place of [
            [longitude + across, latitude],
            [longitude, latitude + along],
          ] as const) {
            const [toX, toY] = toPixel(...place);
            const far = Math.hypot(toX - x, toY - y);
            largest = Math.max(largest, Number.isNaN(far) ? 0 : far);
          }
        }
      }
    }
    expect(count).toBeGreaterThan(20);
    expect(known).toBe(count);
    // Half a pixel, and somewhat more where the map stretches the most.
    expect(largest).toBeLessThan(0.75);
  });
});

describe("the parts of a line on a map", () => {
  /** Of the earth, in pixels. */
  const RADIUS = (6_378_137 * 100) / EARTH;

  it("is all of it when it does not reach the edge", () => {
    const [line = [], ...others] = partsAlong(ALL_OF_IT)([
      [-60, 40],
      [-20, 40],
    ]);
    expect(others).toEqual([]);
    expect(line.length).toBeGreaterThan(2);
  });

  it("end at the edge, one for each time that the line comes back", () => {
    // Around the earth along the equator, of which one half can be seen, and then a part again.
    const parts = partsAlong(ALL_OF_IT)([
      [-180, 0],
      [180, 0],
      [180, 1],
      [-60, 1],
    ]);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.every((pixel) => isFinite(pixel) && fromMiddle(pixel) < RADIUS + 0.5)).toBe(true);
    }
    const [first = []] = parts;
    expect(fromMiddle(first[0] ?? [0, 0])).toBeGreaterThan(RADIUS - 0.5);
    expect(fromMiddle(first.at(-1) ?? [0, 0])).toBeGreaterThan(RADIUS - 0.5);
  });

  it("are nothing when all of it is beyond", () => {
    expect(
      partsAlong(ALL_OF_IT)([
        [130, -40],
        [150, -40],
      ]),
    ).toEqual([]);
  });

  it("are closed along the edge when it is a ring", () => {
    const ring = [
      [-60, 20],
      [120, 20],
      [120, 50],
      [-60, 50],
      [-60, 20],
    ];
    const [part = [], ...others] = partsAlong(ALL_OF_IT)(ring, { isRing: true });
    expect(others).toEqual([]);
    expect(part[0]).toEqual(part.at(-1));
    // It follows the edge there, in steps of a degree.
    const atEdge = part.filter((pixel) => fromMiddle(pixel) > RADIUS - 0.5);
    expect(atEdge.length).toBeGreaterThan(20);
    // As a line, it is open there.
    const [line = []] = partsAlong(ALL_OF_IT)(ring);
    expect(line.filter((pixel) => fromMiddle(pixel) > RADIUS - 0.5).length).toBeLessThan(5);
  });

  it("are on both sides of a map that ends at a meridian", () => {
    const size = 1.5e7;
    const parts = partsAlong(viewOf(CONIC, [-size, -size, size, size]))([
      [70, 50],
      [100, 50],
    ]);
    expect(parts).toHaveLength(2);
    // 84 degrees east is far to the right, and also far to the left.
    const [right = [], left = []] = parts;
    expect(Math.min(...right.map(([x]) => x))).toBeGreaterThan(100);
    expect(Math.max(...left.map(([x]) => x))).toBeLessThan(100);
  });

  it("are the long way when that is written, as in degrees", () => {
    // From 170 west to 170 east through Greenwich, and not over 180 degrees.
    const [part = []] = partsAlong(viewOf(POLE, [-4e6, -4e6, 8e6, 8e6]))([
      [-170, 60],
      [170, 60],
    ]);
    // Greenwich is below the pole.
    expect(Math.max(...part.map(([, y]) => y))).toBeGreaterThan(130);
  });
});
