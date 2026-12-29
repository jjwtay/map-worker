import { describe, expect, it } from "vitest";

import { placeTexts, type TextOwner } from "../src/internal/texts.ts";

/** 10 pixels for each degree. */
const SCALE = { crs: "EPSG:4326", resolution: 0.1 };
const sizeOf = (text: string) => ({ width: text.length * 10, height: 10 });

/** A symbol of 20 pixels with its middle at the place. */
const symbol = (id: string, at: readonly [number, number], more: Partial<TextOwner> = {}) => ({
  id,
  text: "ABC",
  order: 0,
  at,
  box: [-10, -10, 10, 10] as const,
  ...more,
});
const place = (...owners: readonly TextOwner[]) => placeTexts(owners, SCALE, sizeOf);

/** An area whose sides are twice as many degrees long. */
const area = (size: number): TextOwner => ({
  id: "area",
  text: "ABC",
  order: 0,
  label: { places: [[0, 0]], box: [-size, -size, size, size], isLine: false },
});

describe("placeTexts", () => {
  it("writes to the right of a symbol, when there is room", () => {
    // The middle of the text: 10 pixels of the symbol, a gap of 2, and half of the text.
    expect(place(symbol("a", [0, 0])).get("a")).toEqual({ at: [0, 0], x: 27, y: 0 });
  });

  it("goes to another side when another symbol is there, also one without a text", () => {
    const beside = symbol("b", [3, 0], { text: "" });
    const found = place(symbol("a", [0, 0]), beside);
    expect(found.get("a")).toEqual({ at: [0, 0], x: -27, y: 0 });
    expect(found.has("b")).toBe(false);
  });

  it("leaves out a text without room, and the first in the order goes first", () => {
    const crowd = Array.from({ length: 30 }, (_, index) =>
      symbol(`s${index}`, [(index % 6) * 0.3, Math.floor(index / 6) * 0.3], {
        order: index === 29 ? 0 : 1,
      }),
    );
    const found = place(...crowd);
    expect(found.size).toBeLessThan(15);
    // Its symbol is at the corner, so it has room if it goes first.
    expect(found.has("s29")).toBe(true);
  });

  it("never lets two texts cover each other", () => {
    const owners = Array.from({ length: 300 }, (_, index) =>
      symbol(`s${index}`, [((index * 7919) % 400) / 10, ((index * 104_729) % 400) / 10]),
    );
    const boxes = [...place(...owners)].map(([, { at, x, y }]) => [
      at[0] * 10 + x,
      -at[1] * 10 + y,
    ]);
    expect(boxes.length).toBeGreaterThan(20);
    for (const [index, [x = 0, y = 0]] of boxes.entries()) {
      for (const [otherX = 0, otherY = 0] of boxes.slice(index + 1)) {
        expect(Math.abs(x - otherX) >= 29.999 || Math.abs(y - otherY) >= 9.999).toBe(true);
      }
    }
  });

  it("writes in an area where it has room, and not when it is too small", () => {
    expect(place(area(5)).get("area")).toEqual({ at: [0, 0], x: 0, y: 0 });
    expect(place(area(1)).size).toBe(0);
    expect(place(symbol("a", [0, 0]), area(5)).has("area")).toBe(false);
  });
});
