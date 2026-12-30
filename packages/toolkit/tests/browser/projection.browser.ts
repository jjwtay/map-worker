import { Proj4Projection } from "@mapez/mapi-proj4";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import {
  areaPainter,
  drawShapes,
  lookOf,
  projectionFrom,
  projectionOf,
  shapesAt,
  symbolPainter,
  toDegrees,
} from "@map-worker/toolkit/drawing";
import { drawReports, ReportLayer, reportsAt } from "@map-worker/toolkit/live";
import { MemoryStore } from "@map-worker/toolkit/store";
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
});
