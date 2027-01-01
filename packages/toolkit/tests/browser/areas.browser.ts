import { areaPainter, contextOf, paintArea } from "@map-worker/toolkit/drawing";
import { ReportLayer } from "@map-worker/toolkit/live";
import { describe, expect, it } from "vitest";

import { areaOf, type TestArea } from "../areas.ts";
import { drawAsOthers, pixelsOf } from "../drawn-labels.ts";

const { signal } = new AbortController();
const WORLD = [-180, -90, 180, 90] as const;
/** 10 pixels for each degree, with the square from 100 to 300. */
const VIEW = {
  crs: "EPSG:4326",
  bbox: [-20, -20, 20, 20],
  width: 400,
  height: 400,
  pixelRatio: 1,
} as const;

async function start(areas: readonly TestArea[]) {
  const layer = new ReportLayer("alerts", []);
  const reports = areas.map((area) => ({ ...areaOf(area), properties: {} }));
  const painter = areaPainter();
  painter.show(reports);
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

/** How many pixels are nearly white: the edge around the letters of a text. */
function whites(canvas: OffscreenCanvas): number {
  const { data } = canvas.getContext("2d")?.getImageData(0, 0, 400, 400) ?? { data: [] };
  let count = 0;
  for (let index = 0; index < data.length; index += 4) {
    count += [0, 1, 2, 3].every((channel) => (data[index + channel] ?? 0) > 240) ? 1 : 0;
  }
  return count;
}

describe("areaPainter", () => {
  it("draws the filling, the edge and the text of an area", async () => {
    const { painter, drawn } = await start([{}]);
    const image = await painter.draw(drawn, VIEW, signal);
    expect(at(image, 150, 100)).toEqual([255, 0, 0, 255]);
    const [, , , alpha = 0] = at(image, 120, 120);
    expect(alpha).toBeGreaterThan(40);
    expect(alpha).toBeLessThan(60);
    expect(at(image, 50, 50)).toEqual([0, 0, 0, 0]);
    expect(whites(image)).toBeGreaterThan(20);
    expect(painter.reach()).toBeGreaterThan(2);
  });

  it("draws no text that has no room or is empty", async () => {
    const far = { ...VIEW, bbox: [-180, -180, 180, 180] } as const;
    const { painter, drawn } = await start([{}]);
    expect(whites(await painter.draw(drawn, far, signal))).toBe(0);
    const empty = await start([{ text: "" }]);
    expect(whites(await empty.painter.draw(empty.drawn, VIEW, signal))).toBe(0);
  });

  it.each([1, 2])(
    "leaves the texts to others, with all they need, at %i pixels",
    async (pixelRatio) => {
      const { painter, drawn } = await start([
        { id: "a" },
        { id: "b", text: "WIND\nWARNING" },
        { id: "c", text: "HEAT" },
      ]);
      const size = { width: 400 * pixelRatio, height: 400 * pixelRatio, pixelRatio };
      const view = { ...VIEW, ...size };
      const withTexts = await painter.draw(drawn, view, signal);
      const without = await painter.draw(drawn, { ...view, labels: false }, signal);
      expect(whites(without)).toBe(0);
      const labels = painter.labels?.(view) ?? [];
      expect(labels.filter(({ chosen }) => chosen !== undefined).length).toBeGreaterThan(1);
      const others = drawAsOthers(without, labels, view);
      expect(pixelsOf(others) === pixelsOf(withTexts)).toBe(true);
    },
  );

  it("finds the areas at a pixel, the topmost first", async () => {
    const { painter, drawn } = await start([{ id: "a" }, { id: "b" }]);
    expect(painter.idsAt(drawn, VIEW, { i: 200, j: 200, count: 9 })).toEqual(["b", "a"]);
    expect(painter.idsAt(drawn, VIEW, { i: 200, j: 200, count: 1 })).toEqual(["b"]);
    expect(painter.idsAt(drawn, VIEW, { i: 50, j: 50, count: 9 })).toEqual([]);
  });
});

describe("paintArea", () => {
  it("has dashes that grow with the screen", () => {
    const style = { ...areaOf().style, dashes: [4, 8], width: 2 };
    /** How often a line of 96 pixels begins and ends. */
    const changes = (pixelRatio: number) => {
      const context = contextOf(100, 10);
      context.lineCap = "butt";
      const edge = new Path2D("M0 5H96");
      paintArea(context, style, { inside: edge, edge, isArea: false }, pixelRatio);
      const line = Array.from({ length: 100 }, (_, x) => (at(context.canvas, x, 5)[3] ?? 0) > 128);
      return line.filter((isDrawn, x) => x > 0 && isDrawn !== line[x - 1]).length;
    };
    expect(changes(1)).toBe(2 * changes(2) + 1);
  });
});
