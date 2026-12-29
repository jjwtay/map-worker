import type { AreaReport } from "@map-worker/features/drawing";
import { ReportLayer } from "@map-worker/features/live";
import { describe, expect, it } from "vitest";

import { readSigmets, SIGMET_FIELDS } from "../src/internal/sigmets.ts";
import { sigmetXml, type TestSigmet } from "./sigmet-xml.ts";

const { signal } = new AbortController();
const WORLD = [-180, -90, 180, 90] as const;
const read = (sigmets: readonly TestSigmet[]) => readSigmets(sigmetXml(sigmets)).reports;

async function start(sigmets: readonly TestSigmet[]) {
  const layer = new ReportLayer<AreaReport>("weather", SIGMET_FIELDS);
  const now = Date.now();
  const reports = read(sigmets);
  await layer.replace(reports, now);
  const series = async () =>
    (await layer.store.query({ layer: "weather", limit: 9 }, signal)).features.map(
      ({ properties }) => properties.seriesId,
    );
  return { layer, now, reports, series };
}

describe("SIGMETs in a layer", () => {
  it("changes the look of a SIGMET when it begins, once, and keeps it when a file has it again", async () => {
    const { layer, now, reports, series } = await start([{ series: "1", startsIn: 10 }]);
    const looks = async () =>
      (await layer.drawnIn(WORLD, signal)).map(({ report }) => report.style.dashes.length);
    expect(await looks()).toEqual([2]);
    expect(layer.size).toBe(1);
    const begin = layer.nextChange ?? 0;
    expect((begin - now) / 60_000).toBeCloseTo(10, 1);
    expect(await layer.replace(reports, now)).toBe(false);
    expect(await layer.update(begin)).toBe(true);
    expect(await looks()).toEqual([0]);
    expect(await series()).toEqual(["1"]);
    expect(await layer.replace(reports, begin)).toBe(false);
    expect(layer.nextChange).toBeGreaterThan(begin);
  });
});
