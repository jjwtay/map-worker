import { describe, expect, it } from "vitest";

import { readGairmets } from "../src/internal/gairmets.ts";
import { gairmetXml, type TestGairmet } from "./gairmet-xml.ts";

const read = (gairmets: readonly TestGairmet[]) => {
  const { reports, problems } = readGairmets(gairmetXml(gairmets));
  expect(problems).toBe(0);
  return reports;
};
const time = (hours: string): number => Date.parse(`2026-12-28T${hours}:00Z`);

describe("readGairmets", () => {
  it("gives each its properties, its style and a label", () => {
    const [report] = read([{}]);
    expect(report).toMatchObject({
      properties: {
        product: "gairmet",
        series: "TANGO",
        hazard: "TURB-LO",
        severity: "MOD",
        baseFtMsl: 0,
        topFtMsl: 12_000,
        label: "G-AIRMET, moderate turbulence, surface to 12,000 ft",
      },
      style: { dashes: [8, 4], text: "MOD TURB\nSFC-120" },
    });
  });

  it("has a base at the freezing level as a field of its own, since it is no number", () => {
    const altitude = `<altitude min_ft_msl="FZL" max_ft_msl="19000"/>
      <fzl_altitude><min_ft_msl>4000</min_ft_msl><max_ft_msl>9000</max_ft_msl></fzl_altitude>`;
    const [report] = read([{ series: "ZULU", hazard: "ICE", altitude }]);
    expect(report?.properties).toMatchObject({
      baseIsFreezingLevel: true,
      topFtMsl: 19_000,
      freezingLevelBaseFtMsl: 4000,
      freezingLevelTopFtMsl: 9000,
    });
    expect(report?.properties).not.toHaveProperty("baseFtMsl");
  });

  it("has a freezing level as a line", () => {
    const altitude = '<altitude level_ft_msl="8000"/>';
    const [report] = read([{ hazard: "FZLVL", severity: "", isLine: true, altitude }]);
    expect(report).toMatchObject({
      geometry: { type: "LineString" },
      properties: { levelFtMsl: 8000 },
      style: { text: "080", fillOpacity: 0 },
    });
  });

  it("shows each until the next moment, and the first at once", () => {
    const reports = read([{ valid: "18:00" }, { valid: "15:00" }, { valid: "21:00" }]);
    expect(reports.map(({ startsAt, endsAt }) => [startsAt, endsAt])).toEqual([
      [time("18:00"), time("21:00")],
      [undefined, time("18:00")],
      [time("21:00"), time("23:59") + 60_000],
    ]);
  });

  it("does not show one for longer when the next moment has none", () => {
    // There is no hazard of the series at 18:00, or at any time after 15:00.
    const reports = read([{ valid: "15:00" }, { valid: "21:00" }]);
    expect(reports[0]?.endsAt).toBe(time("18:00"));
  });

  it("takes the latest issue when a file has two", () => {
    const reports = read([
      { issued: "08:45", valid: "15:00", tag: "old" },
      { issued: "14:45", valid: "15:00", tag: "new" },
      { issued: "08:45", valid: "15:00", tag: "other", series: "ZULU" },
    ]);
    expect(reports.map(({ properties }) => properties.tag)).toEqual(["new", "other"]);
  });

  it("keeps several of the same hazard apart", () => {
    const reports = read([{ west: -110 }, { west: -90 }]);
    expect(new Set(reports.map(({ id }) => id)).size).toBe(2);
  });
});
