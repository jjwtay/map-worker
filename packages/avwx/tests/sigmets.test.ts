import { describe, expect, it } from "vitest";

import { readSigmets } from "../src/internal/sigmets.ts";
import { sigmetXml } from "./sigmet-xml.ts";

describe("readSigmets", () => {
  it("gives each SIGMET an id, its properties, its style and its end", () => {
    const { reports, problems } = readSigmets(sigmetXml([{ series: "7", hazard: "TURB" }]));
    expect(problems).toBe(0);
    expect(reports).toHaveLength(1);
    const [report] = reports;
    expect(report).toMatchObject({
      id: "EHAA/7/2026-12-28T00:00:00.000Z/TURB",
      geometry: { type: "Polygon" },
      properties: {
        product: "sigmet",
        firId: "EHAA",
        seriesId: "7",
        hazard: "TURB",
        qualifier: "SEV",
        baseFtMsl: 25_000,
        topFtMsl: 39_000,
        rawText: "SIGMET 7",
        label: "SIGMET, severe turbulence, 25,000 to 39,000 ft",
      },
      style: { text: "SEV TURB\n250-390" },
    });
    expect(report?.endsAt).toBe(Date.parse(String(report?.properties.validTo)));
  });

  it("keeps those that have the same name apart", () => {
    const { reports } = readSigmets(sigmetXml([{ top: 30_000 }, { top: 20_000 }]));
    expect(new Set(reports.map(({ id }) => id)).size).toBe(2);
  });

  it("counts what it leaves out, and keeps the others", () => {
    const line = [
      [1, 1],
      [1, 1],
    ] as const;
    const { reports, problems } = readSigmets(
      sigmetXml([{ series: "1" }, { series: "2", area: line }, { series: "3" }]),
    );
    expect(reports.map(({ properties }) => properties.seriesId)).toEqual(["1", "3"]);
    expect(problems).toBe(1);
  });

  it("fails with what is not a document of the Aviation Weather Center", () => {
    expect(() => readSigmets("<html><body>Log in</body></html>")).toThrow();
    expect(() => readSigmets("")).toThrow();
  });

  it("can be told that there are none", () => {
    expect(readSigmets(sigmetXml([]))).toEqual({ reports: [], problems: 0 });
  });
});

describe("a SIGMET that begins later", () => {
  const { reports } = readSigmets(sigmetXml([{ startsIn: 30, endsIn: 90 }]));
  const [upcoming, active] = reports;

  it("has a dotted edge and the time in its text until then", () => {
    const from = String(upcoming?.properties["validFrom"]);
    const [hours, minutes] = [from.slice(11, 13), from.slice(14, 16)];
    expect(upcoming?.style.dashes).toEqual([1, 6]);
    expect(upcoming?.style.text).toBe(`SEV TURB\n250-390\nFROM ${hours}${minutes}Z`);
    expect(upcoming?.properties["label"]).toMatch(`, from ${hours}:${minutes} UTC`);
    expect(upcoming?.endsAt).toBe(Date.parse(from));
  });

  it("is like the others from then on, and has the same id", () => {
    expect(reports).toHaveLength(2);
    expect(active?.style).toMatchObject({ dashes: [], text: "SEV TURB\n250-390" });
    expect(active?.id).toBe(upcoming?.id);
    expect(active?.startsAt).toBe(upcoming?.endsAt);
  });
});
