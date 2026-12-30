import { Proj4Projection } from "@mapez/mapi-proj4";
import {
  contextOf,
  type DrawingView,
  type DrawnSymbol,
  drawSymbol,
  projectionFrom,
  type Size,
  symbolPainter,
} from "@map-worker/toolkit/drawing";
import { ReportLayer } from "@map-worker/toolkit/live";
import { describe, expect, it, vi } from "vitest";

import { symbolOf, type TestSymbol } from "../symbols.ts";

const { signal } = new AbortController();
const WORLD = [-180, -90, 180, 90] as const;
/** 10 pixels for each degree, with 0 and 0 at the pixel 200. */
const VIEW = {
  crs: "EPSG:4326",
  bbox: [-20, -20, 20, 20],
  width: 400,
  height: 400,
  pixelRatio: 1,
} as const;
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const NOTHING = [0, 0, 0, 0];

async function start(symbols: readonly TestSymbol[], room?: Size) {
  const reports = symbols.map(symbolOf);
  const painter = symbolPainter(room);
  painter.show(reports);
  const layer = new ReportLayer("symbols", []);
  await layer.replace(reports, Date.now());
  const byId = new Map(reports.map((report) => [report.id, report]));
  const drawn = (await layer.drawnIn(WORLD, signal)).flatMap(({ wkb, report: { id } }) => {
    const report = byId.get(id);
    return report === undefined ? [] : [{ wkb, report }];
  });
  return { painter, drawn };
}

const at = (canvas: OffscreenCanvas, x: number, y: number): readonly number[] =>
  Array.from(canvas.getContext("2d")?.getImageData(x, y, 1, 1).data ?? []);

describe("symbolPainter", () => {
  it("draws a symbol with its middle at the place", async () => {
    const { painter, drawn } = await start([{}]);
    const image = await painter.draw(drawn, VIEW, signal);
    expect([at(image, 190, 190), at(image, 209, 209)]).toEqual([RED, RED]);
    expect([at(image, 189, 200), at(image, 200, 210)]).toEqual([NOTHING, NOTHING]);
    expect(painter.reach()).toBe(11);
  });

  it("draws it with its anchor at the place, and finds it there", async () => {
    const { painter, drawn } = await start([{ anchor: [0, 20] }]);
    const image = await painter.draw(drawn, VIEW, signal);
    expect([at(image, 200, 199), at(image, 219, 180)]).toEqual([RED, RED]);
    expect([at(image, 199, 199), at(image, 200, 200)]).toEqual([NOTHING, NOTHING]);
    expect(painter.reach()).toBe(21);
    expect(painter.idsAt(drawn, VIEW, { i: 219, j: 180, count: 9 })).toEqual(["1"]);
    expect(painter.idsAt(drawn, VIEW, { i: 195, j: 205, count: 9 })).toEqual([]);
  });

  it("has as many pixels as the screen", async () => {
    const { painter, drawn } = await start([{ imageKey: "a" }]);
    const sharp = { ...VIEW, width: 800, height: 800, pixelRatio: 2 };
    const image = await painter.draw(drawn, sharp, signal);
    expect([at(image, 380, 380), at(image, 419, 419)]).toEqual([RED, RED]);
    expect([at(image, 379, 400), at(image, 400, 420)]).toEqual([NOTHING, NOTHING]);
  });

  it("has the higher rank on top, then the later one, and finds it first", async () => {
    const { painter, drawn } = await start([
      { id: "late", color: "#00ff00", time: 2 },
      { id: "high", color: "#0000ff", rank: 1 },
      { id: "early", time: 1 },
    ]);
    expect(at(await painter.draw(drawn, VIEW, signal), 200, 200)).toEqual(BLUE);
    const pixel = { i: 200, j: 200 };
    expect(painter.idsAt(drawn, VIEW, { ...pixel, count: 9 })).toEqual(["high", "late", "early"]);
    expect(painter.idsAt(drawn, VIEW, { ...pixel, count: 1 })).toEqual(["high"]);
  });

  it("leaves out those that have no room, but not those that are preferred", async () => {
    const both = [
      { id: "a", at: [-1, 0] },
      { id: "b", at: [1, 0], color: "#0000ff" },
    ] as const;
    const { painter, drawn } = await start(both, { width: 40, height: 40 });
    const first = await painter.draw(drawn, VIEW, signal);
    expect([at(first, 185, 200), at(first, 215, 200)]).toEqual([RED, NOTHING]);
    painter.prefer(new Set(["b"]));
    const second = await painter.draw(drawn, VIEW, signal);
    expect([at(second, 185, 200), at(second, 215, 200)]).toEqual([NOTHING, BLUE]);
  });

  it("makes one image for all with the same key", async () => {
    const symbol = vi.fn<(north: number) => DrawnSymbol>(symbolOf().symbol);
    const reports = ["a", "b", "c"].map((id, index) => ({
      ...symbolOf({ id, at: [index * 5, 0], imageKey: "same" }),
      symbol,
    }));
    const painter = symbolPainter();
    painter.show(reports);
    const drawn = reports.map((report) => ({ wkb: new Uint8Array(), report }));
    const image = await painter.draw(drawn, VIEW, signal);
    expect([200, 250, 300].map((x) => at(image, x, 200))).toEqual([RED, RED, RED]);
    expect(symbol).toHaveBeenCalledOnce();
  });

  it("says where north is, for those that show a direction", async () => {
    const symbol = vi.fn<(north: number) => DrawnSymbol>(symbolOf().symbol);
    const view: DrawingView = {
      ...VIEW,
      crs: "EPSG:5041",
      projection: projectionFrom(new Proj4Projection("EPSG:5041")),
      bbox: [-3e6, -3e6, 7e6, 7e6],
    };
    const drawnAt = async (hasDirection: boolean, shown: DrawingView) => {
      symbol.mockClear();
      const painter = symbolPainter();
      const reports = [0, 90, 90.2, 180].map((longitude, index) => ({
        ...symbolOf({
          id: `${index}`,
          at: [longitude, 60 + index],
          imageKey: "same",
          hasDirection,
        }),
        symbol,
      }));
      painter.show(reports);
      const drawn = reports.map((report) => ({ wkb: new Uint8Array(), report }));
      await painter.draw(drawn, shown, signal);
      return symbol.mock.calls.map(([north]) => north);
    };
    // There is one image for each degree.
    expect((await drawnAt(true, view)).toSorted((a, b) => a - b)).toEqual([0, 180, 270]);
    expect(await drawnAt(false, view)).toEqual([0]);
    expect(await drawnAt(true, VIEW)).toEqual([0]);
  });

  it("stops when nobody waits any more", async () => {
    const { painter } = await start([]);
    const many = Array.from({ length: 500 }, (_, index) => ({
      wkb: new Uint8Array(),
      report: symbolOf({ id: `${index}` }),
    }));
    const controller = new AbortController();
    const drawing = painter.draw(many, VIEW, controller.signal);
    controller.abort();
    await expect(drawing).rejects.toThrow();
  });
});

const transform = [1, 0, 0, 1, 0, 0] as const;
function drawnWith(marks: DrawnSymbol["marks"]): OffscreenCanvas {
  const context = contextOf(40, 40);
  drawSymbol(context, { marks, width: 40, height: 40 });
  return context.canvas;
}

describe("drawSymbol", () => {
  it("leaves a hole where the filling is evenodd", () => {
    const mark = { type: "path", transform, data: "M0 0H40V40H0ZM10 10H30V30H10Z", fill: "#f00" };
    expect(at(drawnWith([{ ...mark, type: "path" }]), 20, 20)).toEqual(RED);
    const withHole = drawnWith([{ ...mark, type: "path", fillRule: "evenodd" }]);
    expect([at(withHole, 5, 20), at(withHole, 20, 20)]).toEqual([RED, NOTHING]);
  });

  it("draws lines and texts, each with its own transform", () => {
    const canvas = drawnWith([
      {
        type: "path",
        transform: [10, 0, 0, 10, 0, 5],
        data: "M0 0H4",
        stroke: "#00f",
        strokeWidth: 0.4,
      },
      {
        type: "text",
        transform: [1, 0, 0, 1, 0, 20],
        text: "█",
        x: 20,
        y: 18,
        align: "center",
        font: "16px monospace",
        fill: "#f00",
        strokeWidth: 0,
      },
    ]);
    expect(at(canvas, 20, 5)).toEqual(BLUE);
    expect(at(canvas, 20, 33)).toEqual(RED);
  });
});
