import {
  areaLabel,
  type LabelSpot,
  type MapLabel,
  placeLabels,
  symbolLabel,
} from "@map-worker/toolkit/drawing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { areaOf, type TestArea } from "./areas.ts";

/** 10 pixels for each degree. */
const SCALE = { crs: "EPSG:4326", resolution: 0.1 };
/** Two lines: 60 by 29 pixels. */
const TEXT = "FLOOD\nWATCH";

const measureText = (text: string) => ({ width: 12 * text.length - 3 });

// Node.js has no canvas. Here, each letter is 12 pixels wide, and the light edge has 3 in all.
beforeAll(() => {
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => ({ measureText });
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

/** A symbol of 20 pixels with its middle at the place, and a text of 36 by 16 pixels. */
const symbol = (
  id: string,
  at: readonly [number, number],
  { text = "ABC", order = 0 }: { readonly text?: string; readonly order?: number } = {},
): MapLabel => symbolLabel({ id, text, color: "#000", order, at, box: [-10, -10, 10, 10] });

const area = (more: TestArea = {}): MapLabel => areaLabel(areaOf({ text: TEXT, ...more }));
const places = (labels: readonly MapLabel[], resolution: number): readonly LabelSpot[] => [
  ...placeLabels(labels, { crs: "EPSG:4326", resolution }).values(),
];

/** A square around 0 whose sides are twice as many degrees long. */
const square = (size: number): NonNullable<TestArea["area"]> => [
  [-size, -size],
  [size, -size],
  [size, size],
  [-size, size],
  [-size, -size],
];

describe("the texts of symbols", () => {
  it("go to the right of a symbol, when there is room", () => {
    // The middle of the text: 10 pixels of the symbol, a gap of 2, and half of the text.
    expect(placeLabels([symbol("a", [0, 0])], SCALE).get("a")).toEqual({ at: [0, 0], x: 30, y: 0 });
  });

  it("go to another side when another symbol is there, also one without a text", () => {
    const beside = symbol("b", [3, 0], { text: "" });
    const found = placeLabels([symbol("a", [0, 0]), beside], SCALE);
    expect(found.get("a")).toEqual({ at: [0, 0], x: -30, y: 0 });
    expect(found.has("b")).toBe(false);
  });

  it("are left out without room, and the first in the order goes first", () => {
    const crowd = Array.from({ length: 30 }, (_, index) =>
      symbol(`s${index}`, [(index % 6) * 0.3, Math.floor(index / 6) * 0.3], {
        order: index === 29 ? 0 : 1,
      }),
    );
    const found = placeLabels(crowd, SCALE);
    expect(found.size).toBeLessThan(15);
    // Its symbol is at the corner, so it has room if it goes first.
    expect(found.has("s29")).toBe(true);
  });

  it("never cover each other", () => {
    const all = Array.from({ length: 300 }, (_, index) =>
      symbol(`s${index}`, [((index * 7919) % 400) / 10, ((index * 104_729) % 400) / 10]),
    );
    const boxes = [...placeLabels(all, SCALE).values()].map(({ at, x, y }) => [
      at[0] * 10 + x,
      -at[1] * 10 + y,
    ]);
    expect(boxes.length).toBeGreaterThan(20);
    for (const [index, [x = 0, y = 0]] of boxes.entries()) {
      for (const [otherX = 0, otherY = 0] of boxes.slice(index + 1)) {
        expect(Math.abs(x - otherX) >= 35.999 || Math.abs(y - otherY) >= 15.999).toBe(true);
      }
    }
  });
});

describe("the texts of areas", () => {
  it("are left out when they are larger than their area", () => {
    // The square is 20 degrees wide.
    expect(places([area()], 0.3)).toHaveLength(1);
    expect(places([area()], 0.4)).toHaveLength(0);
    expect(places([area({ text: "" })], 0.01)).toHaveLength(0);
  });

  it("move apart when areas cover each other", () => {
    const found = places([area({ id: "1" }), area({ id: "2" }), area({ id: "3" })], 0.1);
    expect(found).toHaveLength(3);
    for (const [index, { at }] of found.entries()) {
      for (const { at: other } of found.slice(index + 1)) {
        const isApart = Math.abs(at[0] - other[0]) >= 6 || Math.abs(at[1] - other[1]) >= 2.9;
        expect(isApart).toBe(true);
      }
    }
  });

  it("are left out without room beside the others, also beside symbols", () => {
    expect(places([area({ id: "1" }), area({ id: "2" })], 0.3)).toHaveLength(1);
    const small = area({ id: "area", area: square(3.5) });
    expect(placeLabels([small], SCALE).has("area")).toBe(true);
    expect(placeLabels([symbol("a", [0, 0]), small], SCALE).has("area")).toBe(false);
  });

  it("go into the small area first, since the large one has more places", () => {
    const small = [
      [-4, -2],
      [4, -2],
      [4, 2],
      [-4, 2],
      [-4, -2],
    ] as const;
    const labels = placeLabels([area({ id: "large" }), area({ id: "small", area: small })], {
      crs: "EPSG:4326",
      resolution: 0.12,
    });
    expect(labels.get("small")?.at[1]).toBeCloseTo(0, 5);
    expect(Math.abs(labels.get("large")?.at[1] ?? 0)).toBeGreaterThan(3);
  });

  it("do not depend on the order of the reports", () => {
    const all = [area({ id: "1" }), area({ id: "2" }), area({ id: "3" })];
    const scale = { crs: "EPSG:3857", resolution: 15_000 };
    // Two maps are equal whatever the order of their entries.
    expect(placeLabels(all.toReversed(), scale)).toEqual(placeLabels(all, scale));
  });

  it("go where they are told, after the symbols", () => {
    const first = { ...area({ id: "large" }), order: 0 };
    const second = { ...area({ id: "small", area: square(4) }), order: 1 };
    const labels = placeLabels([second, first], SCALE);
    expect(labels.get("large")).toEqual({ at: [0, expect.closeTo(0, 9)], x: 0, y: 0 });
    expect(labels.get("small")?.at).not.toEqual([0, 0]);
  });
});
