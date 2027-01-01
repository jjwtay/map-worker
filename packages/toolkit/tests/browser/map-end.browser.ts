import { Proj4Projection } from "@mapez/mapi-proj4";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import {
  areaPainter,
  type DrawingView,
  drawShapes,
  lookOf,
  prepareShape,
  projectionFrom,
  SeenArea,
  shapesAt,
  symbolPainter,
  visibleShape,
} from "@map-worker/toolkit/drawing";
import { drawReports, ReportLayer, reportsAt } from "@map-worker/toolkit/live";
import { MemoryStore, type Shape } from "@map-worker/toolkit/store";
import { describe, expect, it } from "vitest";

import { areaOf } from "../areas.ts";
import { symbolOf } from "../symbols.ts";

const { signal } = new AbortController();
const NOTHING = [0, 0, 0, 0];
const RED = [255, 0, 0, 255];
const EARTH = 6_500_000;
/** Half of the earth from space, with the place of 0, 0 at the pixel 100. Its edge is 98 pixels away. */
const GLOBE: DrawingView = {
  crs: "",
  projection: projectionFrom(new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0 +datum=WGS84")),
  bbox: [-EARTH, -EARTH, EARTH, EARTH],
  width: 200,
  height: 200,
  pixelRatio: 1,
};
const RADIUS = (100 * 6_378_137) / EARTH;
/** The same size, for what is around the meridian of 15 degrees. */
const UTM: DrawingView = {
  ...GLOBE,
  projection: projectionFrom(new Proj4Projection("EPSG:32633")),
  bbox: [-9.5e6, -1e7, 1.05e7, 1e7],
};

const pixelsOf = (canvas: OffscreenCanvas): Uint8ClampedArray =>
  canvas.getContext("2d")?.getImageData(0, 0, 200, 200).data ?? new Uint8ClampedArray();
const at = (canvas: OffscreenCanvas, x: number, y: number): readonly number[] =>
  Array.from(pixelsOf(canvas).slice(4 * (200 * y + x), 4 * (200 * y + x) + 4));

/** The pixels that have a color, with how far they are from the middle. */
const colored = (canvas: OffscreenCanvas, isColor: (rgba: readonly number[]) => boolean) => {
  const data = pixelsOf(canvas);
  return Array.from({ length: 200 * 200 }, (_, index) => ({
    rgba: Array.from(data.slice(4 * index, 4 * index + 4)),
    x: index % 200,
    y: Math.floor(index / 200),
  }))
    .filter(({ rgba }) => isColor(rgba))
    .map(({ x, y }) => ({ x, y, far: Math.hypot(x + 0.5 - 100, y + 0.5 - 100) }));
};
const isDrawn = ([, , , alpha = 0]: readonly number[]): boolean => alpha > 128;
const isSeen = ([, , , alpha = 0]: readonly number[]): boolean => alpha > 25;
const isBlue = ([red = 0, , blue = 0, alpha = 0]: readonly number[]): boolean =>
  alpha > 128 && blue > red;

async function shapesOf(geometry: FeatureGeometry): Promise<readonly Shape[]> {
  const store = new MemoryStore([
    { name: "all", fields: [], features: [{ id: "a", geometry, properties: {} }] },
  ]);
  const [shapes = []] = await store.shapes("all", [[-360, -90, 360, 90]], signal);
  return shapes;
}

const boxRing = (west: number, south: number, east: number, north: number) => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const LOOKS = [lookOf({ fill: "#f00", stroke: "#00f", strokeWidth: 2 })];

/** From the middle of the map to far behind the horizon, with a hole that goes there too. */
const BEHIND: FeatureGeometry = {
  type: "Polygon",
  coordinates: [boxRing(20, -40, 160, 40), boxRing(50, -10, 130, 10)],
};

describe("an area that goes behind the horizon", () => {
  it("ends there, without an outline, and its hole does too", async () => {
    const shapes = await shapesOf(BEHIND);
    const canvas = await drawShapes(shapes, LOOKS, GLOBE, signal);
    expect(Math.max(...colored(canvas, isDrawn).map(({ far }) => far))).toBeLessThan(RADIUS + 1);
    // Up to the horizon, but for the outlines along the parallels, which end there.
    const x = Math.round(100 + Math.sqrt(RADIUS ** 2 - 40 ** 2));
    expect(at(canvas, x - 3, 60)).toEqual(RED);
    expect(at(canvas, x + 3, 60)).toEqual(NOTHING);
    expect(at(canvas, 195, 100)).toEqual(NOTHING);
    expect(at(canvas, 150, 100)).toEqual(RED);
    const outline = colored(canvas, isBlue).filter(({ far }) => far > RADIUS - 4);
    // Four of them get there, each with some pixels.
    expect(outline.length).toBeGreaterThan(8);
    expect(outline.length).toBeLessThan(80);
  });

  it("is found where it is seen, and not beyond", async () => {
    const shapes = await shapesOf(BEHIND);
    const found = (i: number, j: number) => shapesAt(shapes, LOOKS, GLOBE, { i, j, count: 5 });
    expect(found(170, 60)).toEqual(["a"]);
    expect(found(195, 20)).toEqual([]);
    expect(found(180, 100)).toEqual([]);
    expect(found(20, 100)).toEqual([]);
  });

  it("is the same when only what can be seen is chosen before", async () => {
    const all = await drawShapes(await shapesOf(BEHIND), LOOKS, GLOBE, signal);
    const rings = BEHIND.type === "Polygon" ? BEHIND.coordinates : [];
    // Many positions, as a file has them.
    const dense = rings.map((ring) =>
      ring.flatMap(([x = 0, y = 0], index) => {
        const [toX = x, toY = y] = ring[index + 1] ?? [];
        return Array.from({ length: 300 }, (_, i) => [
          x + ((toX - x) * i) / 300,
          y + ((toY - y) * i) / 300,
        ]);
      }),
    );
    const prepared = prepareShape("area", {
      positions: Float64Array.from(dense.flat(2)),
      parts: Uint32Array.from(dense, (_, index) => dense.slice(0, index).flat().length),
    });
    const seen = prepared && visibleShape(prepared, new SeenArea(GLOBE, GLOBE.bbox, 2));
    const some = await drawShapes(seen ? [{ id: "a", ...seen }] : [], LOOKS, GLOBE, signal);
    const [a, b] = [pixelsOf(all), pixelsOf(some)];
    expect(a.filter((value, index) => Math.abs(value - (b[index] ?? 0)) > 128).length).toBeLessThan(
      40,
    );
  });
});

describe("shapes beyond the edge of a map", () => {
  it("are not drawn, also where proj4 has a place for them", async () => {
    const lines: FeatureGeometry = {
      type: "MultiLineString",
      coordinates: [
        [
          [170, 10],
          [190, 20],
        ],
      ],
    };
    const points: FeatureGeometry = {
      type: "MultiPoint",
      coordinates: [
        [-165, 5],
        [160, -40],
      ],
    };
    for (const geometry of [
      { type: "Polygon", coordinates: [boxRing(150, -20, 178, 20)] } as const,
      lines,
      points,
    ]) {
      for (const view of [GLOBE, UTM]) {
        const canvas = await drawShapes(await shapesOf(geometry), LOOKS, view, signal);
        expect(colored(canvas, isDrawn)).toEqual([]);
      }
    }
  });

  it("do not cover the map when only a part of them is on it", async () => {
    // All of the south of the earth. On this map it is what is below the equator.
    const south: FeatureGeometry = {
      type: "Polygon",
      coordinates: [
        [
          ...Array.from({ length: 37 }, (_, index) => [-180 + 10 * index, -10]),
          [180, -90],
          [-180, -90],
          [-180, -10],
        ],
      ],
    };
    const canvas = await drawShapes(await shapesOf(south), LOOKS, UTM, signal);
    // The equator is at the pixel 100, and 10 degrees are 11 pixels. The map ends at 48 degrees south.
    expect(at(canvas, 100, 120)).toEqual(RED);
    expect(at(canvas, 100, 148)).toEqual(RED);
    expect(at(canvas, 100, 160)).toEqual(NOTHING);
    expect(at(canvas, 100, 100)).toEqual(NOTHING);
    expect(at(canvas, 60, 90)).toEqual(NOTHING);
    expect(at(canvas, 100, 40)).toEqual(NOTHING);
  });
});

describe("reports beyond the edge of a map", () => {
  it("are areas that end there, and are found where they are seen", async () => {
    const area = { ...areaOf({ id: "a", text: "" }), geometry: BEHIND };
    const drawn = { reports: new ReportLayer<typeof area>("areas", []), painter: areaPainter() };
    drawn.painter.show([area]);
    await drawn.reports.replace([area], Date.now());
    const canvas = await drawReports(drawn, GLOBE, signal);
    // Up to the horizon.
    expect(at(canvas, 186, 60)[3]).toBeGreaterThan(0);
    expect(Math.max(...colored(canvas, isSeen).map(({ far }) => far))).toBeLessThan(RADIUS + 1);
    const found = (i: number, j: number) => reportsAt(drawn, GLOBE, { i, j, count: 5 }, signal);
    expect(await found(170, 60)).toEqual(["a"]);
    expect(await found(195, 20)).toEqual([]);
  });

  it("are symbols that are not there, and not in a corner of the image", async () => {
    // With the pole on the map, all longitudes are, and so the layer is asked for them.
    const view: DrawingView = {
      ...GLOBE,
      projection: projectionFrom(
        new Proj4Projection("+proj=ortho +lat_0=40 +lon_0=0 +datum=WGS84"),
      ),
    };
    for (const room of [undefined, { width: 20, height: 20 }]) {
      const symbols = [
        symbolOf({ id: "a", at: [170, 10] }),
        symbolOf({ id: "b", at: [-170, 10], imageKey: "b" }),
      ];
      const reports = new ReportLayer<(typeof symbols)[number]>("symbols", []);
      const drawn = { reports, painter: symbolPainter(room) };
      drawn.painter.show(symbols);
      await reports.replace(symbols, Date.now());
      expect(colored(await drawReports(drawn, view, signal), isDrawn)).toEqual([]);
      expect(await reportsAt(drawn, view, { i: 1, j: 1, count: 5 }, signal)).toEqual([]);
    }
  });
});
