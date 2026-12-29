import { describe, expect, it } from "vitest";

import { placeLabels } from "../src/internal/label-layout.ts";
import { areaOf, type TestArea } from "./areas.ts";

const read = (areas: readonly TestArea[]) => areas.map(areaOf);
/** Every text is 60 by 30 pixels. */
const sizeOf = () => ({ width: 60, height: 30 });
const placed = (areas: readonly TestArea[], resolution: number) => [
  ...placeLabels(read(areas), { crs: "EPSG:4326", resolution }, sizeOf).values(),
];

describe("placeLabels", () => {
  it("leaves out a text that is larger than its area", () => {
    // The square is 20 degrees wide.
    expect(placed([{}], 0.3)).toHaveLength(1);
    expect(placed([{}], 0.4)).toHaveLength(0);
  });

  it("moves texts apart when areas cover each other", () => {
    const same = [{ id: "1" }, { id: "2" }, { id: "3" }];
    const places = placed(same, 0.1);
    expect(places).toHaveLength(3);
    for (const [index, [x, y]] of places.entries()) {
      for (const [otherX, otherY] of places.slice(index + 1)) {
        const isApart = Math.abs(x - otherX) >= 6 || Math.abs(y - otherY) >= 3;
        expect(isApart).toBe(true);
      }
    }
  });

  it("leaves out a text without room beside the others", () => {
    expect(placed([{ id: "1" }, { id: "2" }], 0.3)).toHaveLength(1);
  });

  it("gives the small area its text first, since the large one has more places", () => {
    const small = [
      [-4, -2],
      [4, -2],
      [4, 2],
      [-4, 2],
      [-4, -2],
    ] as const;
    const reports = read([{ id: "large" }, { id: "small", area: small }]);
    const labels = placeLabels(reports, { crs: "EPSG:4326", resolution: 0.12 }, sizeOf);
    const [large, little] = reports.map(({ id }) => labels.get(id));
    expect(little?.[1]).toBeCloseTo(0, 5);
    expect(Math.abs(large?.[1] ?? 0)).toBeGreaterThan(3);
  });

  it("does not depend on the order of the reports", () => {
    const reports = read([{ id: "1" }, { id: "2" }, { id: "3" }]);
    const view = { crs: "EPSG:3857", resolution: 15_000 };
    const entries = (all: typeof reports) =>
      [...placeLabels(all, view, sizeOf)].toSorted(([a], [b]) => (a < b ? -1 : 1));
    expect(entries(reports.toReversed())).toEqual(entries(reports));
  });
});
