import { Proj4Projection } from "@mapez/mapi-proj4";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import {
  areaPainter,
  type DrawingView,
  drawShapes,
  lookOf,
  pixelsOf,
  prepareShape,
  projectionFrom,
  projectionOf,
  SeenArea,
  shapesAt,
  symbolPainter,
  toDegrees,
  visibleShape,
} from "@map-worker/toolkit/drawing";
import { drawReports, ReportLayer, reportsAt } from "@map-worker/toolkit/live";
import { MemoryStore, type Shape } from "@map-worker/toolkit/store";
import { describe, expect, it } from "vitest";

import { areaOf } from "../areas.ts";
import { symbolOf } from "../symbols.ts";

const { signal } = new AbortController();
const RED = [255, 0, 0, 255];
const NOTHING = [0, 0, 0, 0];
const POLE = 2_000_000;
/** 40 kilometers in a pixel, with the north pole at the pixel 100 and Greenwich below it. */
const VIEW = {
  crs: "EPSG:5041",
  projection: projectionFrom(new Proj4Projection("EPSG:5041")),
  bbox: [POLE - 4e6, POLE - 4e6, POLE + 4e6, POLE + 4e6],
  width: 200,
  height: 200,
  pixelRatio: 1,
} as const;

const at = (canvas: OffscreenCanvas, x: number, y: number): readonly number[] =>
  Array.from(canvas.getContext("2d")?.getImageData(x, y, 1, 1).data ?? []);

/** All along two parallels, as a store has it: 10 degrees around the pole. */
const CAP: FeatureGeometry = {
  type: "Polygon",
  coordinates: [
    [
      ...Array.from({ length: 73 }, (_, i): readonly [number, number] => [-180 + 5 * i, 80]),
      [180, 90],
      [-180, 90],
      [-180, 80],
    ],
  ],
};

/** The shapes of a store that only has this one. */
async function shapesOf(geometry: FeatureGeometry): Promise<readonly Shape[]> {
  const store = new MemoryStore([
    { name: "all", fields: [], features: [{ id: "a", geometry, properties: {} }] },
  ]);
  const [shapes = []] = await store.shapes("all", [[-180, -90, 180, 90]], signal);
  return shapes;
}

const ringOf = (west: number, south: number, east: number, north: number) => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

const LOOKS = [lookOf({ fill: "#f00", stroke: "#00f", strokeWidth: 2 })];

/** How many colors of two images are off by more than a line would that is half a pixel beside. */
const differing = (one: OffscreenCanvas, other: OffscreenCanvas): number => {
  const [a = [], b = []] = [one, other].map((canvas): ArrayLike<number> => {
    const context = new OffscreenCanvas(200, 200).getContext("2d");
    if (context === null) {
      throw new Error("no canvas");
    }
    // Colors of what is nearly transparent say nothing.
    context.fillStyle = "white";
    context.fillRect(0, 0, 200, 200);
    context.drawImage(canvas, 0, 0);
    return context.getImageData(0, 0, 200, 200).data;
  });
  return Array.from(a).filter((value, i) => Math.abs(value - (b[i] ?? 0)) > 128).length;
};

/** Degrees, with north up. */
const mercator = (from: number, to: number): DrawingView => ({
  crs: "EPSG:4326",
  bbox: [from, 55, to, 75],
  width: 200,
  height: 200,
  pixelRatio: 1,
});

/** Draws a shape as those of large files are: only what can be seen of it. */
const shapeFor = (positions: readonly number[], parts: readonly number[], view: DrawingView) => {
  const shape = prepareShape(
    "area",
    { positions: Float64Array.from(positions), parts: Uint32Array.from(parts) },
    { canCrossSeam: true },
  );
  const seen = shape && visibleShape(shape, new SeenArea(view, view.bbox, 1));
  return drawShapes(seen ? [{ id: "a", ...seen }] : [], LOOKS, view, signal);
};

const draw = async (geometry: FeatureGeometry, view: DrawingView) =>
  drawShapes(await shapesOf(geometry), LOOKS, view, signal);

describe("a map with a pole in the middle", () => {
  it("has the shapes of a store where they are", async () => {
    const store = new MemoryStore([
      { name: "ice", fields: [], features: [{ id: "cap", geometry: CAP, properties: {} }] },
    ]);
    const box = toDegrees(projectionOf(VIEW), VIEW.bbox, 0);
    const [shapes = []] = await store.shapes("ice", [box], signal);
    const looks = [lookOf({ fill: "#f00", stroke: "none" })];
    const image = await drawShapes(shapes, looks, VIEW, signal);
    // 10 degrees are 1,110 kilometers, or 28 pixels.
    for (const [x, y] of [
      [75, 105],
      [125, 105],
      [105, 75],
      [95, 125],
    ] as const) {
      expect(at(image, x, y)).toEqual(RED);
    }
    for (const [x, y] of [
      [68, 100],
      [132, 100],
      [100, 68],
      [100, 132],
      [77, 77],
    ] as const) {
      expect(at(image, x, y)).toEqual(NOTHING);
    }
    expect(shapesAt(shapes, looks, VIEW, { i: 110, j: 110, count: 9 })).toEqual(["cap"]);
    expect(shapesAt(shapes, looks, VIEW, { i: 77, j: 77, count: 9 })).toEqual([]);
  });

  it("has symbols and areas of reports, also for clicks", async () => {
    // To the right of the pole, at 90 degrees east.
    const place = { type: "Point", coordinates: [90, 80] } as const;
    const symbol = { ...symbolOf({}), geometry: place };
    const symbols = { reports: new ReportLayer<typeof symbol>("s", []), painter: symbolPainter() };
    symbols.painter.show([symbol]);
    await symbols.reports.replace([symbol], Date.now());
    const drawn = await drawReports(symbols, VIEW, signal);
    expect(at(drawn, 128, 100)).toEqual(RED);
    expect(at(drawn, 72, 100)).toEqual(NOTHING);
    expect(await reportsAt(symbols, VIEW, { i: 128, j: 100, count: 9 }, signal)).toEqual(["1"]);

    const area = areaOf({
      text: "",
      area: [
        [70, 70],
        [110, 70],
        [110, 85],
        [70, 85],
        [70, 70],
      ],
    });
    const areas = { reports: new ReportLayer<typeof area>("a", []), painter: areaPainter() };
    areas.painter.show([area]);
    await areas.reports.replace([area], Date.now());
    const filled = await drawReports(areas, VIEW, signal);
    expect(at(filled, 130, 100)[3]).toBeGreaterThan(0);
    expect(at(filled, 100, 130)).toEqual(NOTHING);
    expect(await reportsAt(areas, VIEW, { i: 130, j: 100, count: 9 }, signal)).toEqual(["1"]);
    expect(await reportsAt(areas, VIEW, { i: 100, j: 130, count: 9 }, signal)).toEqual([]);
  });

  /** The same area with only its corners, and with a position at each degree. */
  const corners = [
    [-60, 60],
    [60, 60],
    [60, 75],
    [-60, 75],
    [-60, 60],
  ] as const;
  const detailed = corners.slice(1).flatMap(([toX, toY], index) => {
    const [x, y] = corners[index] ?? [toX, toY];
    return Array.from(
      { length: 121 },
      (_, step) => [x + ((toX - x) * step) / 120, y + ((toY - y) * step) / 120] as const,
    );
  });
  it("has parallels as curves, so that few positions look like many", async () => {
    const images = await Promise.all(
      [corners, detailed].map(async (ring) => {
        const shapes = await shapesOf({ type: "Polygon", coordinates: [ring] });
        return drawShapes(shapes, LOOKS, VIEW, signal);
      }),
    );
    const [few = new OffscreenCanvas(1, 1), many = few] = images;
    // Below the pole at 60 degrees north, which is 84 pixels away. A straight line has 42 there.
    expect(at(few, 100, 170)).toEqual(RED);
    expect(at(few, 100, 190)).toEqual(NOTHING);
    expect(differing(few, many)).toBe(0);
    const shapes = await shapesOf({ type: "Polygon", coordinates: [corners] });
    expect(shapesAt(shapes, LOOKS, VIEW, { i: 100, j: 170, count: 9 })).toEqual(["a"]);

    const drawn = await Promise.all(
      [corners, detailed].map(async (ring) => {
        const area = areaOf({ text: "", area: ring });
        const layer = { reports: new ReportLayer<typeof area>("a", []), painter: areaPainter() };
        layer.painter.show([area]);
        await layer.reports.replace([area], Date.now());
        expect(await reportsAt(layer, VIEW, { i: 100, j: 170, count: 9 }, signal)).toEqual(["1"]);
        return drawReports(layer, VIEW, signal);
      }),
    );
    const [simple = few, exact = few] = drawn;
    expect(at(simple, 100, 170)[3]).toBeGreaterThan(0);
    expect(differing(simple, exact)).toBe(0);
  });
});

describe("an area that a file cut at 180 degrees", () => {
  const [west, east] = [-179.99999999999991, 180];
  const both: FeatureGeometry = {
    type: "MultiPolygon",
    coordinates: [
      [ringOf(170, 60, east, 70)],
      [
        // With a position in the middle of the cut, as only one of the sides can have it.
        [
          [west, 60],
          [-170, 60],
          [-170, 70],
          [west, 70],
          [west, 66],
          [west, 60],
        ],
      ],
    ],
  };
  const BLUE = [0, 0, 255, 255];
  it("has no outline there, on a map of the pole and on others", async () => {
    // At 65 degrees north, right above the pole.
    const [x, y] = pixelsOf(VIEW)(180, 65).map(Math.floor);
    const arctic = await draw(both, VIEW);
    for (const beside of [-2, -1, 0, 1]) {
      expect(at(arctic, (x ?? 0) + beside, y ?? 0)).toEqual(RED);
    }
    // The other edges are still there.
    const [cornerX, cornerY] = pixelsOf(VIEW)(170, 65).map(Math.floor);
    expect(at(arctic, cornerX ?? 0, cornerY ?? 0)).toEqual(BLUE);
    const right = await draw(both, mercator(165, 185));
    expect([at(right, 145, 100), at(right, 148, 100), at(right, 50, 100)]).toEqual([
      RED,
      RED,
      BLUE,
    ]);
    const left = await draw(both, mercator(-185, -165));
    expect([at(left, 55, 100), at(left, 51, 100), at(left, 150, 100)]).toEqual([RED, RED, BLUE]);
    const click = { i: x ?? 0, j: y ?? 0, count: 1 };
    expect(shapesAt(await shapesOf(both), LOOKS, VIEW, click)).toEqual(["a"]);
  });

  it("keeps the border of what ends there", async () => {
    const one: FeatureGeometry = { type: "Polygon", coordinates: [ringOf(170, 60, 180, 70)] };
    expect(at(await draw(one, mercator(165, 185)), 150, 100)).toEqual(BLUE);
    // Only from 60 to 65 does it go on at the other side.
    const part: FeatureGeometry = {
      type: "MultiPolygon",
      coordinates: [[ringOf(170, 60, 180, 70)], [ringOf(-180, 60, -170, 65)]],
    };
    const image = await draw(part, mercator(165, 185));
    expect([at(image, 149, 75), at(image, 148, 125)]).toEqual([BLUE, RED]);
    const line: FeatureGeometry = {
      type: "MultiLineString",
      coordinates: [
        [
          [180, 60],
          [180, 70],
        ],
        [
          [-180, 60],
          [-180, 70],
        ],
      ],
    };
    expect(at(await draw(line, mercator(165, 185)), 150, 100)).toEqual(BLUE);
  });

  it("has no line to a pole that is inside of it", async () => {
    // As the files have the ice around a pole: along the edge of the map.
    const image = await draw(CAP, VIEW);
    for (const [x, y] of [
      [100, 100],
      [99, 99],
      [100, 90],
      [99, 80],
    ] as const) {
      expect(at(image, x, y)).toEqual(RED);
    }
    expect(at(image, 100, 127)).toEqual(BLUE);
  });

  it("is also so when only a part of it can be seen, or it crosses the line without a cut", async () => {
    const cut = both.type === "MultiPolygon" ? both.coordinates.flat() : [];
    const right = await shapeFor(cut.flat(2), [0, 5], mercator(165, 179.9999));
    expect(at(right, 199, 100)).toEqual(RED);
    // Without a cut, its longitudes jump. Both of its copies are at the same place on this map.
    const jumping = [170, 60, -170, 60, -170, 70, 170, 70, 170, 60];
    const arctic = await shapeFor(jumping, [0], VIEW);
    const [x, y] = pixelsOf(VIEW)(180, 65).map(Math.floor);
    expect(at(arctic, x ?? 0, y ?? 0)).toEqual(RED);
  });
});
