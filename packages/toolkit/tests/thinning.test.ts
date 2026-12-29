import { describe, expect, it } from "vitest";

import { thinned } from "../src/internal/thinning.ts";
import { symbolOf } from "./symbols.ts";

const SIZE = { width: 100, height: 50 };
const NONE: ReadonlySet<string> = new Set();
const scale = (resolution: number) => ({ crs: "EPSG:4326", resolution });

describe("thinned", () => {
  it("leaves out what would cover another, by the names", () => {
    // A pixel is a tenth of a degree, so a symbol needs 10 by 5 degrees.
    const reports = [
      symbolOf({ id: "C", at: [9, 0] }),
      symbolOf({ id: "A", at: [0, 0] }),
      symbolOf({ id: "B", at: [0, 4] }),
      symbolOf({ id: "D", at: [10, 0] }),
      symbolOf({ id: "E", at: [0, 5] }),
    ];
    expect(thinned(reports, scale(0.1), SIZE, NONE)).toEqual(new Set(["A", "D", "E"]));
    expect(thinned(reports, scale(0.01), SIZE, NONE).size).toBe(5);
  });

  it("takes those that are preferred first", () => {
    const reports = [symbolOf({ id: "A" }), symbolOf({ id: "Z", at: [1, 0] })];
    expect(thinned(reports, scale(0.1), SIZE, new Set(["Z"]))).toEqual(new Set(["Z"]));
  });

  it("never leaves two that cover each other, nor a gap where one has room", () => {
    const places = new Map(
      Array.from({ length: 400 }, (_, index) => [
        `S${index}`,
        [((index * 7919) % 3600) / 10 - 180, ((index * 104_729) % 1600) / 10 - 80] as const,
      ]),
    );
    const reports = [...places].map(([id, at]) => symbolOf({ id, at }));
    const chosen = thinned(reports, scale(0.1), SIZE, NONE);
    const covers = (a: string, b: string): boolean => {
      const [[ax, ay], [bx, by]] = [places.get(a) ?? [0, 0], places.get(b) ?? [0, 0]];
      return Math.abs(ax - bx) < 9.999 && Math.abs(ay - by) < 4.999;
    };
    for (const id of places.keys()) {
      const others = [...chosen].filter((other) => other !== id && covers(other, id));
      expect(others.length > 0).toBe(!chosen.has(id));
    }
  });
});
