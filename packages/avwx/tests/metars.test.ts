import { describe, expect, it } from "vitest";

import { METAR_FIELDS, readMetars, readTafStations } from "../src/internal/metars.ts";
import { metarXml, stationXml, type TestMetar } from "./metar-xml.ts";

const { signal } = new AbortController();
const read = async (metars: readonly TestMetar[], units?: "aviation") =>
  (await readMetars(metarXml(metars), signal, units === undefined ? {} : { units })).reports;

/** The texts of a station plot. */
const texts = async (units?: "aviation") =>
  (await read([{}], units))[0]
    ?.symbol(0)
    .marks.flatMap((mark) => (mark.type === "text" ? mark.text : []));

describe("readMetars", () => {
  it("gives each its place, its properties and a label", async () => {
    const [report] = await read([{ station: "KJFK", at: [-73.8, 40.6] }]);
    expect(report).toMatchObject({
      id: "KJFK",
      geometry: { type: "Point", coordinates: [-73.8, 40.6] },
      properties: {
        product: "metar",
        stationId: "KJFK",
        temperatureC: 10,
        flightCategory: "IFR",
        ceilingFtAgl: 800,
        rawText: "METAR KJFK",
        label: "KJFK, IFR, overcast, wind from 270° at 15 kt",
      },
    });
    const { clouds } = report?.properties ?? {};
    expect(JSON.parse(String(clouds))).toMatchObject([{ cover: "OVC" }]);
  });

  it("has a field for each property", async () => {
    const names = new Set(METAR_FIELDS.map(({ name }) => name));
    const [report] = await read([{}]);
    for (const name of Object.keys(report?.properties ?? {})) {
      expect(names).toContain(name);
    }
  });

  it("draws a station plot in the units that were asked for", async () => {
    expect(await texts()).toContain("50");
    expect(await texts("aviation")).toContain("10");
  });

  it("has the wind barb of the hemisphere", async () => {
    const [north, south] = await read([{ at: [0, 10] }, { at: [0, -10], station: "SOUTH" }]);
    const lines = (report: typeof north) =>
      JSON.stringify(report?.symbol(0).marks.filter(({ type }) => type === "path"));
    expect(lines(north)).not.toBe(lines(south));
  });

  it("turns the wind barb with north, and not the texts", async () => {
    const [[west], [north]] = await Promise.all([read([{ wind: 270 }]), read([{ wind: 360 }])]);
    expect(west?.hasDirection).toBe(true);
    // Where north is to the right, wind from the west comes from above.
    expect(west?.symbol(90)).toMatchObject({ marks: north?.symbol(0).marks });
    expect(west?.symbol(90).marks).not.toEqual(west?.symbol(0).marks);
    expect(west?.properties["label"]).toContain("270°");
  });

  it("leaves out weather that is not in the text, and counts it as a problem", async () => {
    const metars = [
      { station: "NZSP", text: "GRID29013KT", weather: "GR" },
      { station: "EHAM", text: "27015KT GR", weather: "GR" },
    ];
    const { reports, problems } = await readMetars(metarXml(metars), signal, {});
    expect(reports.map(({ properties }) => properties["weather"])).toEqual([undefined, "GR"]);
    expect(problems).toBe(1);
  });

  it("ends each two hours after it was seen", async () => {
    const [report] = await read([{ age: 30 }]);
    expect(((report?.endsAt ?? 0) - Date.now()) / 60_000).toBeCloseTo(90, 0);
  });

  it("stops when nobody waits for it", async () => {
    await expect(readMetars(metarXml([{}]), AbortSignal.abort(), {})).rejects.toThrow();
  });
});

describe("readTafStations", () => {
  it("gives the stations that send TAFs", () => {
    expect(readTafStations(stationXml({ EHAM: true, EHXX: false, KJFK: true }))).toEqual(
      new Set(["EHAM", "KJFK"]),
    );
  });
});
