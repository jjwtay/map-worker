import { describe, expect, it } from "vitest";

import { valuesOf } from "../src/internal/fields.ts";
import type { Item } from "../src/internal/items.ts";
import { reportOf } from "../src/internal/reports.ts";

/** The symbol of a feature at a place. */
function symbolOf(type: string, properties: object) {
  const item: Item = {
    id: "1",
    key: "1",
    type,
    geometry: { type: "Point", coordinates: [0, 0] },
    fields: valuesOf("a", { "@type": type, ...properties }, { from: 0, until: Infinity }),
    place: undefined,
    links: undefined,
    owners: [],
  };
  const report = reportOf(item, undefined, [], {});
  if (report.draws !== "symbol") {
    throw new Error("It has no symbol");
  }
  return report;
}

describe("the symbols of charts", () => {
  it.each([
    ["Localizer", (course: number) => ({ trueBearing: course })],
    ["HoldingPattern", (course: number) => ({ inboundCourse: course, turnDirection: "LEFT" })],
    [
      "HoldingPattern",
      (course: number) => ({ inboundCourse: `${course}`, turnDirection: "RIGHT" }),
    ],
    ["Localizer", (course: number) => ({ trueBearing: { value: course, uom: "DEG" } })],
  ])("turn with north when they show a course, as that of a %s", (type, withCourse) => {
    const report = symbolOf(type, withCourse(30));
    expect(report.hasDirection).toBe(true);
    expect(report.symbol(0).marks).toEqual(symbolOf(type, withCourse(30)).symbol(0).marks);
    expect(report.symbol(90).marks).toEqual(symbolOf(type, withCourse(120)).symbol(0).marks);
    expect(report.symbol(90).marks).not.toEqual(report.symbol(0).marks);
  });

  it("stay upright otherwise", () => {
    const report = symbolOf("Navaid", { type: "VOR" });
    expect(report.hasDirection ?? false).toBe(false);
    expect(report.symbol(90)).toEqual(report.symbol(0));
  });
});
