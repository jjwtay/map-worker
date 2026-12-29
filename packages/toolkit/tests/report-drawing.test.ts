import type { AreaReport, DrawingView, Painter } from "@map-worker/toolkit/drawing";
import { drawReports, ReportLayer, reportsAt } from "@map-worker/toolkit/live";
import { describe, expect, it, vi } from "vitest";

import { areaOf } from "./areas.ts";

const { signal } = new AbortController();
/** A pixel is one degree. */
const VIEW: DrawingView = {
  crs: "EPSG:4326",
  bbox: [0, 0, 10, 10],
  width: 10,
  height: 10,
  pixelRatio: 1,
};
const IMAGE = {} as OffscreenCanvas;

async function start(reach: number) {
  const reports = new ReportLayer<AreaReport>("areas", []);
  await reports.replace([areaOf({ id: "a" })], 0);
  const drawnIn = vi.spyOn(reports, "drawnIn");
  const painter = {
    show: () => {},
    reach: () => reach,
    draw: vi.fn<Painter<AreaReport>["draw"]>(async () => IMAGE),
    idsAt: vi.fn<Painter<AreaReport>["idsAt"]>((near) => near.map(({ report }) => report.id)),
  };
  return { reports, painter, drawnIn };
}

describe("drawReports", () => {
  it("draws what is in the image, or reaches into it", async () => {
    const { reports, painter, drawnIn } = await start(2);
    expect(await drawReports({ reports, painter }, VIEW, signal)).toBe(IMAGE);
    expect(drawnIn).toHaveBeenCalledWith([-2, -2, 12, 12], signal);
    const [near, view, given] = painter.draw.mock.calls[0] ?? [];
    expect(near?.map(({ report }) => report.id)).toEqual(["a"]);
    expect([view, given]).toEqual([VIEW, signal]);
  });
});

describe("reportsAt", () => {
  it("gives the ids at a pixel, also a little beside it", async () => {
    const { reports, painter, drawnIn } = await start(2);
    const pixel = { i: 4, j: 5, count: 1 };
    expect(await reportsAt({ reports, painter }, VIEW, pixel, signal)).toEqual(["a"]);
    expect(painter.idsAt).toHaveBeenCalledWith(expect.anything(), VIEW, pixel);
    // The pixel is the box [4, 4, 5, 5], and a click can be some pixels off.
    const [west, south, east, north] = drawnIn.mock.calls[0]?.[0] ?? [];
    expect([Number(east) - Number(west), Number(north) - Number(south)]).toEqual([
      expect.closeTo(1 + 2 * (4 - Number(west)), 9),
      expect.closeTo(1 + 2 * (4 - Number(south)), 9),
    ]);
    expect(west).toBeLessThan(2);
  });
});
