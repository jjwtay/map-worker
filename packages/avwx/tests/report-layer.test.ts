import { describe, expect, it } from "vitest";

import { ReportLayer } from "../src/internal/report-layer.ts";
import { readSigmets, SIGMET_FIELDS } from "../src/internal/sigmets.ts";
import { sigmetXml, type TestSigmet } from "./sigmet-xml.ts";

const { signal } = new AbortController();
const WORLD = [-180, -90, 180, 90] as const;
const read = (sigmets: readonly TestSigmet[]) => readSigmets(sigmetXml(sigmets)).reports;

async function start(sigmets: readonly TestSigmet[]) {
  const layer = new ReportLayer("weather", SIGMET_FIELDS);
  const now = Date.now();
  const reports = read(sigmets);
  await layer.replace(reports, now);
  const series = async () =>
    (await layer.store.query({ layer: "weather", limit: 9 }, signal)).features.map(
      ({ properties }) => properties.seriesId,
    );
  return { layer, now, reports, series };
}

describe("ReportLayer", () => {
  it("has reports to draw and to query", async () => {
    const { layer, series } = await start([{ series: "1" }, { series: "2" }]);
    expect(await series()).toEqual(["1", "2"]);
    const drawn = await layer.drawnIn(WORLD, signal);
    expect(drawn.map(({ report }) => report.properties.seriesId)).toEqual(["1", "2"]);
    expect(await layer.drawnIn([50, 50, 60, 60], signal)).toEqual([]);
  });

  it("only changes what is not the same", async () => {
    const { layer, now, reports, series } = await start([{ series: "1" }, { series: "2" }]);
    expect(await layer.replace(reports, now)).toEqual([]);
    const area = [
      [20, 20],
      [30, 20],
      [30, 30],
      [20, 20],
    ] as const;
    const [first] = reports;
    const next = [...(first === undefined ? [] : [first]), ...read([{ series: "3", area }])];
    // Where the second was, and where the third is.
    expect(await layer.replace(next, now)).toEqual([
      [-10, -10, 10, 10],
      [20, 20, 30, 30],
    ]);
    expect(await series()).toEqual(["1", "3"]);
  });

  it("replaces a report that says something else now", async () => {
    const { layer, now } = await start([{ top: 39_000 }]);
    expect(await layer.replace(read([{ top: 41_000 }]), now)).not.toEqual([]);
    const [one] = await layer.drawnIn(WORLD, signal);
    expect(one?.report.style.text).toBe("SEV TURB\n250-410");
  });

  it("takes away what is over, and never adds it", async () => {
    const { layer, now, reports, series } = await start([
      { series: "1", endsIn: 10 },
      { series: "2", endsIn: 60 },
      { series: "3", endsIn: -1 },
    ]);
    expect(await series()).toEqual(["1", "2"]);
    const end = layer.nextEnd ?? 0;
    expect((end - now) / 60_000).toBeCloseTo(10, 1);
    expect(await layer.removeOver(end - 1)).toEqual([]);
    expect(await layer.removeOver(end)).toHaveLength(1);
    expect(await series()).toEqual(["2"]);
    // The file can still have it.
    await layer.replace(reports, end);
    expect(await series()).toEqual(["2"]);
  });
});
