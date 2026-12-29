import type { BoundingBox } from "@map-worker/core/plugin";
import { openShapefile, type ReadRange, writeShapefile } from "@shapefile-ts/parser";
import { describe, expect, it } from "vitest";

import { Budget } from "../src/internal/budget.ts";
import { PartShapes } from "../src/internal/part-shapes.ts";

const { signal } = new AbortController();
const COUNT = 1000;
/** Squares in a row, one for each degree of 0.1, with 200 positions each. The first is around all. */
const { files } = writeShapefile(
  {
    records: Array.from({ length: COUNT }, (_, i) => {
      const [west, east] = i === 0 ? [0, 100] : [i / 10, i / 10 + 0.05];
      const side = Array.from({ length: 50 }, (_unused, k) => k / 49);
      const ring = [
        ...side.map((k) => [west, k]),
        ...side.map((k) => [west + k * (east - west), 1]),
        ...side.map((k) => [east, 1 - k]),
        ...side.map((k) => [east - k * (east - west), 0]),
      ].flat();
      const parts = Uint32Array.of(0);
      return { shape: { type: "polygon", positions: Float64Array.from(ring), parts } };
    }),
  },
  { qix: true },
);
const RECORD = 200 * 16;

async function start({ cacheBytes = 100_000_000, delay = 0 } = {}) {
  const shp = files.shp ?? new Uint8Array(0);
  const asked = { requests: 0, bytes: 0, fails: false };
  const read: ReadRange = async (offset, length, given) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    given?.throwIfAborted();
    if (asked.fails) {
      throw new Error("offline");
    }
    const part = shp.slice(offset, offset + length);
    asked.requests += 1;
    asked.bytes += part.length;
    return part;
  };
  const { shx = shp, qix = shp } = files;
  const file = await openShapefile({ shp: read, shx, qix });
  const shapes = new PartShapes(file, new Budget(cacheBytes));
  asked.bytes = 0;
  const numbers = async (box: BoundingBox, given = signal, isAhead = false) =>
    (await shapes.near(box, given, isAhead)).map(({ number }) => number);
  return { asked, shapes, numbers };
}
const at = (west: number, east: number): BoundingBox => [west, 0.2, east, 0.8];

describe("shapes that are read in parts", () => {
  it("are those near a box, in the order of the file", async () => {
    const { asked, numbers } = await start();
    expect(await numbers(at(50, 50.31))).toEqual([1, 501, 502, 503, 504]);
    expect(await numbers(at(10, 10.01))).toEqual([1, 101]);
    expect(await numbers(at(9.9, 50.11))).toEqual([
      1,
      ...Array.from({ length: 403 }, (_, i) => i + 100),
    ]);
    expect(await numbers([200, 0, 201, 1])).toEqual([]);
    expect(asked.bytes).toBeLessThan(500 * RECORD * 1.2);
  });

  it("are read once, also when the map moves", async () => {
    const { asked, numbers } = await start();
    await numbers(at(50, 60));
    const before = { ...asked };
    await numbers(at(50, 60));
    await numbers(at(52, 53));
    expect(asked).toEqual(before);
    await numbers(at(52, 61));
    expect(asked.bytes - before.bytes).toBeLessThan(40 * RECORD);
  });

  it("are read once for images that need the same at the same time", async () => {
    const { asked, numbers } = await start({ delay: 2 });
    const boxes = [at(50, 52), at(52, 54), at(54, 56), at(56, 58)];
    const all = await Promise.all(boxes.map(async (box) => numbers(box)));
    expect(all.map((found) => found[0])).toEqual([1, 1, 1, 1]);
    expect(all[3]).toContain(570);
    // Those of a request between them are read as well, but none twice.
    expect(asked.bytes).toBeLessThan(120 * RECORD);
    expect(asked.requests).toBeLessThan(12);
  });

  it("are not read together for images that are far from each other", async () => {
    const { asked, numbers } = await start();
    await Promise.all([numbers(at(1, 2)), numbers(at(98, 99))]);
    expect(asked.bytes).toBeLessThan(100 * RECORD);
  });

  it("are read on when only one of two images is not needed any more", async () => {
    const { asked, numbers } = await start({ delay: 30 });
    const controller = new AbortController();
    const gone = numbers(at(50, 52), controller.signal);
    const kept = numbers(at(52, 54));
    setTimeout(() => controller.abort(new Error("moved")), 8);
    await expect(gone).rejects.toThrow("moved");
    expect(await kept).toContain(530);

    const both = new AbortController();
    const others = numbers(at(10, 40), both.signal);
    setTimeout(() => both.abort(new Error("moved")), 8);
    await expect(others).rejects.toThrow("moved");
    const { bytes } = asked;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked.bytes).toBe(bytes);
    expect(await numbers(at(20, 20.01))).toEqual([1, 201]);
  });

  it("come first for the images that somebody waits for", async () => {
    const { numbers } = await start({ delay: 2 });
    const order: string[] = [];
    const run = async (name: string, box: BoundingBox, isAhead: boolean) => {
      await numbers(box, signal, isAhead);
      order.push(name);
    };
    await Promise.all([run("ahead", at(1, 2), true), run("now", at(90, 91), false)]);
    expect(order).toEqual(["now", "ahead"]);
  });

  it("can be read again after it has failed", async () => {
    const { asked, numbers } = await start();
    asked.fails = true;
    await expect(numbers(at(50, 51))).rejects.toThrow("offline");
    asked.fails = false;
    expect(await numbers(at(50, 50.01))).toEqual([1, 501]);
  });

  it("are let go of when there are too many, those first that were not used for long", async () => {
    const { asked, numbers } = await start({ cacheBytes: 60 * RECORD });
    const box = at(50, 53);
    const complete = await numbers(box);
    await numbers(at(10, 13));
    const { bytes } = asked;
    await numbers(at(10, 13));
    expect(asked.bytes).toBe(bytes);
    // They go with the next message.
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await numbers(box)).toEqual(complete);
    expect(asked.bytes).toBeGreaterThan(bytes);
    // An image that needs more than there may be is complete all the same.
    expect(await numbers(at(20, 40))).toHaveLength(202);
  });
});
