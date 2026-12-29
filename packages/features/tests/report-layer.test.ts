import type { AreaReport } from "@map-worker/features/drawing";
import { ReportLayer } from "@map-worker/features/live";
import { describe, expect, it } from "vitest";

import { areaOf } from "./areas.ts";

const { signal } = new AbortController();
const WORLD = [-180, -90, 180, 90] as const;
const NOW = Date.parse("2026-12-28T12:00:00Z");
const FIELDS = [
  { name: "name", type: "string" },
  { name: "text", type: "string" },
] as const;

async function start(reports: readonly AreaReport[]) {
  const layer = new ReportLayer<AreaReport>("alerts", FIELDS);
  await layer.replace(reports, NOW);
  const names = async () =>
    (await layer.store.query({ layer: "alerts", limit: 9 }, signal)).features.map(({ id }) => id);
  const texts = async () =>
    (await layer.drawnIn(WORLD, signal)).map(({ report }) => report.style.text);
  return { layer, names, texts };
}

describe("ReportLayer", () => {
  it("has reports to draw and to query", async () => {
    const { layer, names } = await start([areaOf({ id: "a" }), areaOf({ id: "b" })]);
    expect(await names()).toEqual(["a", "b"]);
    expect(layer.size).toBe(2);
    const drawn = await layer.drawnIn(WORLD, signal);
    expect(drawn.map(({ report }) => report.id)).toEqual(["a", "b"]);
    expect(await layer.drawnIn([50, 50, 60, 60], signal)).toEqual([]);
  });

  it("only changes what is not the same", async () => {
    const { layer, names } = await start([areaOf({ id: "a" }), areaOf({ id: "b" })]);
    const [before] = layer.reports;
    expect(await layer.replace([areaOf({ id: "a" }), areaOf({ id: "b" })], NOW)).toBe(false);
    expect(await layer.replace([areaOf({ id: "a" }), areaOf({ id: "c" })], NOW)).toBe(true);
    expect(await names()).toEqual(["a", "c"]);
    expect([...layer.reports][0]).toBe(before);
  });

  it("replaces a report that says something else now", async () => {
    const { layer, texts } = await start([areaOf({ text: "FLOOD" })]);
    expect(await layer.replace([areaOf({ text: "STORM" })], NOW)).toBe(true);
    expect(await texts()).toEqual(["STORM"]);
  });

  it("takes away what is over, and never adds it", async () => {
    const reports = [
      areaOf({ id: "a", endsAt: NOW + 10 }),
      areaOf({ id: "b", endsAt: NOW + 60 }),
      areaOf({ id: "c", endsAt: NOW - 1 }),
    ];
    const { layer, names } = await start(reports);
    expect(await names()).toEqual(["a", "b"]);
    expect(layer.nextChange).toBe(NOW + 10);
    expect(await layer.update(NOW + 9)).toBe(false);
    expect(await layer.update(NOW + 10)).toBe(true);
    expect(await names()).toEqual(["b"]);
    // The list can still have it.
    await layer.replace(reports, NOW + 10);
    expect(await names()).toEqual(["b"]);
  });

  it("shows what begins later only then", async () => {
    const { layer, names } = await start([
      areaOf({ id: "a" }),
      areaOf({ id: "b", startsAt: NOW + 10 }),
    ]);
    expect(await names()).toEqual(["a"]);
    expect(layer.nextChange).toBe(NOW + 10);
    expect(await layer.update(NOW + 10)).toBe(true);
    expect(await names()).toEqual(["a", "b"]);
    expect(layer.nextChange).toBeUndefined();
  });

  it("keeps a report without a place for queries, and does not draw it", async () => {
    const layer = new ReportLayer("alerts", FIELDS);
    await layer.replace([{ id: "a", geometry: null, properties: { name: "a" } }], NOW);
    const { features } = await layer.store.query({ layer: "alerts", limit: 9 }, signal);
    expect(features).toMatchObject([{ id: "a", geometry: null }]);
    expect(await layer.drawnIn(WORLD, signal)).toEqual([]);
  });

  it("goes from one report to the next with the same id", async () => {
    const reports = [
      areaOf({ text: "SOON", endsAt: NOW + 10 }),
      areaOf({ text: "NOW", startsAt: NOW + 10 }),
    ];
    const { layer, names, texts } = await start(reports);
    expect(await texts()).toEqual(["SOON"]);
    expect(await layer.replace(reports, NOW)).toBe(false);
    expect(await layer.update(NOW + 10)).toBe(true);
    expect(await texts()).toEqual(["NOW"]);
    expect(await names()).toEqual(["1"]);
    expect(await layer.replace(reports, NOW + 10)).toBe(false);
  });
});
