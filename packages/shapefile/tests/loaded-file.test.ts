import type { BoundingBox } from "@map-worker/core/plugin";
import type { MapProjection } from "@map-worker/toolkit";
import { Web } from "@map-worker/toolkit/loading";
import { wktOfEpsg, writeShapefile } from "@shapefile-ts/parser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Budget } from "../src/internal/budget.ts";
import { LoadedFile } from "../src/internal/loaded-file.ts";
import type { Shared } from "../src/internal/open-file.ts";
import { projected, sinusoidal } from "./projections.ts";
import { type Served, serveRanges } from "./range-server.ts";

const { signal } = new AbortController();
const COUNT = 400;
const DEGREE = 20037508.342789244 / 180;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Squares with 1000 positions each, one for each degree from the west. All are about 6 MB. */
function squares(name: string, scale = 1) {
  const records = Array.from({ length: COUNT }, (_, i) => {
    const x = -100 + i / 2;
    const ring = Array.from({ length: 1000 }, (_unused, k) => {
      const angle = (-2 * Math.PI * (k % 999)) / 999;
      return [(x + 0.1 * Math.cos(angle)) * scale, 0.1 * Math.sin(angle) * scale];
    }).flat();
    return {
      shape: {
        type: "polygon" as const,
        positions: Float64Array.from(ring),
        parts: Uint32Array.of(0),
      },
      attributes: { NAME: `${name} ${i + 1}` },
    };
  });
  const prj = wktOfEpsg(scale === 1 ? 4326 : 3857);
  const { files } = writeShapefile({ records, ...(prj && { prj }) }, { qix: true });
  return files;
}
const original = squares("old");
const BOX = [-100.1, -0.1, 99.6, 0.1].map((one): unknown => expect.closeTo(one, 3));

function served(files: ReturnType<typeof squares>, modified?: string): Record<string, Served> {
  return Object.fromEntries(
    Object.entries(files).map(([extension, bytes]) => [
      `a.${extension}`,
      { bytes: new Uint8Array(bytes), ...(modified !== undefined && { modified }) },
    ]),
  );
}

async function open(url = "https://a.example/a.shp", more: Partial<Shared> = {}) {
  const onChange = vi.fn();
  const shared = { web: new Web(), budget: new Budget(1e8), maxBytes: 1e8, ...more };
  const file = new LoadedFile({ data: url }, {}, shared, onChange);
  file.start();
  await vi.waitFor(() => expect(file.status.type).not.toMatch(/waiting|loading/));
  const numbers = async (box: BoundingBox) =>
    (await file.near(box, signal)).map(({ shape }) => shape.number);
  return { file, numbers, onChange };
}

/** Has no degrees for some positions. */
const withGap: MapProjection["unproject"] = ({ x, y }) =>
  x > 50 && x < 50.05 ? undefined : sinusoidal.unproject({ x, y });

describe("a large shapefile on a server", () => {
  it("is opened with a few requests, and says what it is", async () => {
    const asked = serveRanges(served(original));
    const { file } = await open();
    expect(file.status).toMatchObject({
      type: "loaded",
      features: COUNT,
      problems: 0,
      warnings: [],
      bbox: BOX,
    });
    expect(asked.length).toBeLessThan(8);
    // Its fields are known, for WFS.
    expect(file.description).toMatchObject({ fields: [{ name: "NAME", type: "string" }] });
  });

  it("reads what is in a box", async () => {
    const asked = serveRanges(served(original));
    const { file, numbers } = await open();
    const before = file.status.type === "loaded" ? file.status.read : 0;
    expect(await numbers([49.9, 0, 51.1, 1])).toEqual([301, 302, 303]);
    expect(file.status).toMatchObject({ read: expect.any(Number) });
    const after = file.status.type === "loaded" ? file.status.read : 0;
    expect(after - before).toBeGreaterThan(3 * 16_000);
    expect(after - before).toBeLessThan(6 * 17_000); // with those beside them
    const { length } = asked;
    expect(await file.attributes(302, signal)).toEqual({ NAME: "old 302" });
    // Such a small table came with its header.
    expect(asked).toHaveLength(length);
  });

  it("knows a deleted record once it is clicked", async () => {
    const files = served(original);
    const dbf = files["a.dbf"]?.bytes ?? new Uint8Array(0);
    const view = new DataView(dbf.buffer);
    dbf[view.getUint16(8, true) + 301 * view.getUint16(10, true)] = 0x2a;
    serveRanges(files);
    const { file, numbers } = await open();
    expect(await numbers([50.4, 0, 50.6, 1])).toEqual([302]);
    expect(await file.attributes(302, signal)).toBeUndefined();
  });

  it("is found by degrees when it is in web mercator", async () => {
    serveRanges(served(squares("meters", DEGREE)));
    const { file, numbers } = await open();
    expect(await numbers([49.9, 0, 51.1, 1])).toEqual([301, 302, 303]);
    expect(file.status).toMatchObject({ bbox: BOX });
  });

  it("is found with the function of the application when it is in another system", async () => {
    // The squares are at the equator, where degrees are the same in both.
    const files = served(original);
    files["a.prj"] = { bytes: new TextEncoder().encode(projected("Sinusoidal")) };
    const asked = serveRanges(files);
    const { file, numbers } = await open(undefined, { projections: () => sinusoidal });
    expect(await numbers([49.9, 0, 51.1, 1])).toEqual([301, 302, 303]);
    const { length } = asked;
    // Nothing is there, so nothing is read.
    expect(await numbers([49.9, 20, 51.1, 30])).toEqual([]);
    expect(asked).toHaveLength(length);
    expect(file.status).toMatchObject({ warnings: [] });
    const without = await open();
    expect(without.file.status).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/Sinusoidal/),
    });
  });

  it("says when some positions could not be converted", async () => {
    const files = served(original);
    files["a.prj"] = { bytes: new TextEncoder().encode(projected("Sinusoidal")) };
    serveRanges(files);
    const { file, numbers } = await open(undefined, {
      projections: () => ({ ...sinusoidal, unproject: withGap }),
    });
    await numbers([49.9, 0, 51.1, 1]);
    expect(file.status).toMatchObject({ warnings: [expect.stringMatching(/converted/)] });
  });

  it("says that a .qix would help, and works without it", async () => {
    serveRanges({ ...served(original), "a.qix": undefined });
    const { file, numbers } = await open();
    expect(file.status).toMatchObject({ warnings: [expect.stringMatching(/\.qix/)] });
    expect(await numbers([49.9, 0, 51.1, 1])).toEqual([301, 302, 303]);
  });

  it("is opened again when it has changed, and an image has only the new shapes", async () => {
    const files = served(original);
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(0);
    serveRanges(files);
    const { file, numbers, onChange } = await open();
    await numbers([49.9, 0, 51.1, 1]);
    onChange.mockClear();
    now.mockReturnValue(20_000);
    Object.assign(files, served(squares("new", 1), "Tue, 29 Dec 2026 10:00:00 GMT"));
    const both = await Promise.all([numbers([-50, 0, -49.9, 1]), numbers([-20, 0, -19.9, 1])]);
    expect(both).toEqual([[101], [161]]);
    expect(onChange.mock.calls.filter(([isNew]) => isNew === true)).toHaveLength(1);
    expect(await file.attributes(101, signal)).toEqual({ NAME: "new 101" });
    // One that changes all the time is an error, and is not loaded without end.
    Object.assign(files, served(original, "Wed, 30 Dec 2026 10:00:00 GMT"));
    await expect(numbers([80, 0, 80.1, 1])).rejects.toThrow(/has changed/);
  });

  it("stays after a request that fails", async () => {
    const files = served(original);
    serveRanges(files);
    const { file, numbers } = await open();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(numbers([49.9, 0, 51.1, 1])).rejects.toThrow(/status 503/);
    const query = async () =>
      file.withRecords(
        async (records) => records.query({ layer: "a", ids: ["400"], limit: 1 }, signal),
        signal,
      );
    await expect(query()).rejects.toThrow(/status 503/);
    serveRanges(files);
    expect(await numbers([49.9, 0, 51.1, 1])).toEqual([301, 302, 303]);
    expect(await query()).toMatchObject({ features: [{ properties: { NAME: "old 400" } }] });
    expect(file.status.type).toBe("loaded");
  });

  it("has only the shapes that fit a rule, and says what is wrong with one", async () => {
    serveRanges(served(original));
    const shared = { web: new Web(), budget: new Budget(1e8), maxBytes: 1e8 };
    const start = async (field: string) => {
      const filter = { op: "like", field, pattern: "%2" } as const;
      const details = { name: "squares", rules: [{ filter }] };
      const file = new LoadedFile({ data: "https://a.example/a.shp" }, details, shared, () => {});
      file.start();
      await vi.waitFor(() => expect(file.status.type).not.toMatch(/waiting|loading/));
      return { file, filters: [filter] };
    };
    const { file, filters } = await start("NAME");
    const found = await file.near([49.9, 0, 56.1, 1], signal, { filters });
    expect(found.map(({ shape, rule }) => [shape.number, rule])).toEqual([
      [302, 0],
      [312, 0],
    ]);
    const wrong = await start("NAMES");
    expect(wrong.file.status).toEqual({
      type: "failed",
      message: expect.stringMatching(/rule 1 of the layer "squares".*NAMES/),
      features: 0,
    });
  });

  it("answers questions for records once it is loaded, or says why it is not", async () => {
    serveRanges(served(original));
    const shared = { web: new Web(), budget: new Budget(1e8), maxBytes: 1e8 };
    const start = (data: string) => new LoadedFile({ data }, {}, shared, () => {});
    const waiting = start("https://a.example/a.shp");
    expect(waiting.description).toBeUndefined();
    const count = await waiting.withRecords(
      async (records) => records.count({ layer: "a" }, signal),
      signal,
    );
    expect(count).toBe(COUNT);
    const missing = start("https://a.example/b.shp");
    await expect(missing.withRecords(async () => 1, signal)).rejects.toThrow(/404/);
  });
});
