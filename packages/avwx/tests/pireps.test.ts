import { describe, expect, it } from "vitest";

import { PIREP_FIELDS, readPireps } from "../src/internal/pireps.ts";
import { pirepXml, type TestPirep } from "./pirep-xml.ts";

const read = (pireps: readonly TestPirep[]) => {
  const { reports, problems } = readPireps(pirepXml(pireps), { plainReports: true });
  expect(problems).toBe(0);
  return reports;
};
const rankOf = (pirep: TestPirep): number => read([pirep])[0]?.rank ?? Number.NaN;

describe("readPireps", () => {
  it("gives each its place, its properties and its symbol", () => {
    const [report] = read([{ at: [-80, 36], turbulence: "MOD", icing: "LGT" }]);
    expect(report).toMatchObject({
      geometry: { type: "Point", coordinates: [-80, 36] },
      properties: {
        product: "pirep",
        reportType: "PIREP",
        aircraftType: "B738",
        altitudeFtMsl: 32_000,
        rawText: "UA /TP B738",
        label: "Moderate turbulence, light icing",
      },
      size: { width: 64, height: 32 },
    });
    expect(report?.symbol(0)).toMatchObject({ width: 64, height: 32, anchor: [32, 16] });
  });

  it("leaves out those of neither turbulence nor icing, unless they are asked for", () => {
    const xml = pirepXml([{}, { turbulence: "NEG" }, { isUrgent: true }, { icing: "LGT" }]);
    expect(readPireps(xml, {}).reports).toHaveLength(3);
    expect(readPireps(xml, { plainReports: true }).reports).toHaveLength(4);
  });

  it("has lists as JSON, since a field has no lists", () => {
    const [report] = read([{ turbulence: "MOD", clouds: true }]);
    const { turbulence, clouds } = report?.properties ?? {};
    expect(JSON.parse(String(turbulence))).toEqual([{ intensity: "MOD" }]);
    expect(JSON.parse(String(clouds))).toEqual([{ cover: "OVC", baseFtMsl: 2000 }]);
    expect(report?.properties).not.toHaveProperty("icing");
  });

  it("has a field for each property", () => {
    const names = new Set(PIREP_FIELDS.map(({ name }) => name));
    const [report] = read([{ turbulence: "MOD", icing: "MOD", clouds: true, isUrgent: true }]);
    for (const name of Object.keys(report?.properties ?? {})) {
      expect(names).toContain(name);
    }
  });

  it("puts what is worse over what is not", () => {
    const ranks = [
      rankOf({}),
      rankOf({ turbulence: "NEG" }),
      rankOf({ turbulence: "LGT" }),
      rankOf({ turbulence: "NEG", icing: "MOD" }),
      rankOf({ icing: "SEV" }),
      rankOf({ turbulence: "EXTM" }),
    ];
    expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it("puts wind shear and urgent reports with the severe ones", () => {
    const severe = rankOf({ turbulence: "SEV" });
    expect(rankOf({ turbulence: "LGT", turbulenceType: "LLWS" })).toBe(severe);
    expect(rankOf({ isUrgent: true })).toBe(severe);
  });

  it("puts an intensity that is not known over none", () => {
    expect(rankOf({ turbulence: "ODD" })).toBeGreaterThan(rankOf({ turbulence: "NEG" }));
    expect(rankOf({ turbulence: "ODD" })).toBeLessThan(rankOf({ turbulence: "LGT" }));
  });

  it("ends each two hours after it was seen", () => {
    const [report] = read([{ age: 30 }]);
    expect(((report?.endsAt ?? 0) - Date.now()) / 60_000).toBeCloseTo(90, 0);
  });

  it("has the same ids for the same reports in another order", () => {
    const pireps = [{ aircraft: "A320" }, { aircraft: "B738" }, { at: [1, 1] }] as const;
    const ids = read(pireps).map(({ id }) => id);
    expect(new Set(ids).size).toBe(3);
    expect(read(pireps.toReversed()).map(({ id }) => id)).toEqual(ids.toReversed());
  });

  it("keeps two reports apart that are the same in all of that", () => {
    expect(new Set(read([{}, {}]).map(({ id }) => id)).size).toBe(2);
  });
});
