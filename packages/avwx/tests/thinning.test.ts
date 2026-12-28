import { describe, expect, it } from "vitest";

import { readMetars } from "../src/internal/metars.ts";
import { thinned } from "../src/internal/thinning.ts";
import { metarXml, type TestMetar } from "./metar-xml.ts";

const SIZE = { width: 100, height: 50 };
const NONE: ReadonlySet<string> = new Set();
const read = async (metars: readonly TestMetar[]) =>
  (await readMetars(metarXml(metars), new AbortController().signal, {})).reports;
const scale = (resolution: number) => ({ crs: "EPSG:4326", resolution });

describe("thinned", () => {
  it("leaves out what would cover another, by the names", async () => {
    // A pixel is a tenth of a degree, so a plot is 10 by 5 degrees.
    const reports = await read([
      { station: "C", at: [9, 0] },
      { station: "A", at: [0, 0] },
      { station: "B", at: [0, 4] },
      { station: "D", at: [10, 0] },
      { station: "E", at: [0, 5] },
    ]);
    expect(thinned(reports, scale(0.1), SIZE, NONE)).toEqual(new Set(["A", "D", "E"]));
    expect(thinned(reports, scale(0.01), SIZE, NONE).size).toBe(5);
  });

  it("takes those that are preferred first", async () => {
    const reports = await read([
      { station: "A", at: [0, 0] },
      { station: "Z", at: [1, 0] },
    ]);
    expect(thinned(reports, scale(0.1), SIZE, new Set(["Z"]))).toEqual(new Set(["Z"]));
  });

  it("never leaves two that cover each other, nor a gap where one has room", async () => {
    const metars = Array.from({ length: 400 }, (_, index) => ({
      station: `S${index}`,
      at: [((index * 7919) % 3600) / 10 - 180, ((index * 104_729) % 1600) / 10 - 80] as const,
    }));
    const reports = await read(metars);
    const chosen = thinned(reports, scale(0.1), SIZE, NONE);
    const placeOf = (id: string) => metars.find(({ station }) => station === id)?.at ?? [0, 0];
    const covers = (a: string, b: string): boolean => {
      const [[ax, ay], [bx, by]] = [placeOf(a), placeOf(b)];
      return Math.abs(ax - bx) < 9.999 && Math.abs(ay - by) < 4.999;
    };
    for (const { station } of metars) {
      const others = [...chosen].filter((id) => id !== station && covers(id, station));
      expect(others.length > 0).toBe(!chosen.has(station));
    }
  });
});
