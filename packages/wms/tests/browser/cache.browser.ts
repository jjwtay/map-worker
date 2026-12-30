import type { OutdatedArea, PluginHandle } from "@map-worker/core";
import { describe, expect, it, vi } from "vitest";

import type { GetMapOptions } from "../../src/index.js";
import { addSquare, BLUE, map, pixel, pluginUrl, RED, start } from "./helpers.js";
import type { SquareContract } from "./plugins/square-contract.js";

type Square = PluginHandle<SquareContract>;

const drawn = async (square: Square): Promise<number> =>
  (await square.request({ type: "square:heard" })).drawn;

describe("the cache", () => {
  it("answers the same request without the plugin, with an image of its own", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    const first = await client.wms.getMap(map("red"));
    first.image.close();
    const second = await client.wms.getMap(map("red"));
    expect(await pixel(second.image)).toEqual(RED);
    expect(second.failed).toEqual([]);
    second.image.close();
    expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(RED);
    expect(await drawn(red)).toBe(1);
  });

  it("knows a box again that differs by the noise of floating point", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap({ ...map("red"), bbox: [0.1 + 0.2, 0, 100, 100] });
    await client.wms.getMap({ ...map("red"), bbox: [0.3, 0, 100, 100 + 1e-10] });
    expect(await drawn(red)).toBe(1);
  });

  it.each<Partial<GetMapOptions>>([
    { styles: ["night"] },
    { bbox: [1, 0, 101, 100] },
    { width: 11 },
    { height: 11 },
    { pixelRatio: 2 },
    { transparent: false },
    { bgcolor: "#00ff00" },
    { flipY: true },
    { format: "image/png" },
    { time: "2026-01-01" },
    { elevation: 5 },
    { dimensions: { run: 1 } },
  ])("draws again for %o", async (more) => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap(map("red"));
    await client.wms.getMap({ ...map("red"), ...more });
    await client.wms.getMap({ ...map("red"), ...more });
    expect(await drawn(red)).toBe(2);
  });

  it("can be left out, for one request or for all", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap({ ...map("red"), cache: false });
    await client.wms.getMap({ ...map("red"), cache: false });
    expect(await drawn(red)).toBe(2);
    const without = await start({ cache: false });
    const other = await addSquare(without, { name: "red", color: "#f00" });
    await without.wms.getMap(map("red"));
    await without.wms.getMap(map("red"));
    expect(await drawn(other)).toBe(2);
  });

  it("drops what was used longest ago when it is full", async () => {
    // An image of 10 x 10 has 400 bytes.
    const client = await start({ cache: { maxBytes: 800 } });
    const red = await addSquare(client, { name: "red", color: "#f00" });
    const at = (west: number) =>
      client.wms.getMap({ ...map("red"), bbox: [west, 0, west + 100, 100] as const });
    for (const west of [1, 2, 1, 3]) await at(west);
    expect(await drawn(red)).toBe(3);
    await at(1);
    expect(await drawn(red)).toBe(3);
    await at(2);
    expect(await drawn(red)).toBe(4);
  });

  it("does not keep an image that is larger than all of it", async () => {
    const client = await start({ cache: { maxBytes: 399 } });
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap(map("red"));
    expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(RED);
    expect(await drawn(red)).toBe(2);
    await expect(start({ cache: { maxBytes: -1 } })).rejects.toBeInstanceOf(RangeError);
  });

  it("does not keep an image that misses a layer", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await addSquare(client, { name: "bad", color: "#f00", behavior: "throw" });
    await client.wms.getMap(map("red", "bad"));
    expect((await client.wms.getMap(map("red", "bad"))).failed).toHaveLength(1);
    expect(await drawn(red)).toBe(2);
  });
});

describe("invalidating", () => {
  it.each<[string, OutdatedArea, boolean]>([
    ["the layer", { layer: "red" }, true],
    ["another layer", { layer: "blue" }, false],
    ["an area in the box", { layer: "red", crs: "EPSG:3857", bbox: [50, 50, 60, 60] }, true],
    ["an area beside the box", { layer: "red", crs: "EPSG:3857", bbox: [200, 0, 300, 9] }, false],
    // It cannot be compared, so it is taken as one that overlaps.
    ["an area in another CRS", { layer: "red", crs: "EPSG:4326", bbox: [200, 0, 300, 9] }, true],
    [
      "one of several areas in the box",
      {
        layer: "red",
        areas: [
          { crs: "EPSG:4326", bbox: [200, 0, 300, 9] },
          { crs: "EPSG:3857", bbox: [200, 0, 300, 9] },
          { crs: "EPSG:3857", bbox: [50, 50, 60, 60] },
        ],
      },
      true,
    ],
    [
      "several areas, with none in the box in its own CRS",
      {
        layer: "red",
        areas: [
          { crs: "EPSG:4326", bbox: [0, 0, 1, 1] },
          { crs: "EPSG:3857", bbox: [200, 0, 300, 9] },
        ],
      },
      false,
    ],
    // Nothing is known about its own.
    [
      "areas in other CRSs only",
      { layer: "red", areas: [{ crs: "EPSG:4326", bbox: [200, 0, 300, 9] }] },
      true,
    ],
    ["the style", { layer: "red", style: "day" }, true],
    ["another style", { layer: "red", style: "night" }, false],
  ])("%s", async (_, area, again) => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    const outdated = vi.fn();
    client.worker.on("outdated", outdated);
    await client.wms.getMap({ ...map("red"), styles: ["day"] });
    red.send({ type: "square:invalidate", area });
    await client.wms.getMap({ ...map("red"), styles: ["day"] });
    expect(await drawn(red)).toBe(again ? 2 : 1);
    expect(outdated).toHaveBeenCalledExactlyOnceWith(area);
  });

  it("one style drops the images of the default style too, which can be that one", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap(map("red"));
    red.send({ type: "square:invalidate", area: { layer: "red", style: "night" } });
    await client.wms.getMap(map("red"));
    expect(await drawn(red)).toBe(2);
  });

  it("goes for the layers inside of a layer, and for the one around it", async () => {
    const client = await start();
    const group = await addSquare(client, { name: "group", color: "#f00", children: ["a", "b"] });
    const all = async () => {
      for (const name of ["group", "a", "b"]) await client.wms.getMap(map(name));
      return drawn(group);
    };
    expect(await all()).toBe(3);
    group.send({ type: "square:invalidate", area: { layer: "a" } });
    expect(await all()).toBe(5);
    group.send({ type: "square:invalidate", area: { layer: "group" } });
    expect(await all()).toBe(8);
  });

  it("happens when a style or a plugin is removed, and not when a style is added", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    const outdated = vi.fn();
    client.worker.on("outdated", outdated);
    const day = { ...map("red"), styles: ["day"] };
    await client.wms.getMap(day);
    await red.request({ type: "square:styles", styles: ["day", "night", "dusk"] });
    await client.wms.getMap(day);
    expect(outdated).not.toHaveBeenCalled();
    expect(await drawn(red)).toBe(1);
    await red.request({ type: "square:styles", styles: ["night"] });
    expect(outdated.mock.calls).toEqual([
      [{ layer: "red", style: "day" }],
      [{ layer: "red", style: "dusk" }],
    ]);
    outdated.mockClear();
    await client.wms.getMap(map("red"));
    await red.remove();
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "red" });
    await addSquare(client, { name: "red", color: "#00f" });
    expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(BLUE);
  });

  it("while it is drawn keeps an image out, and later requests draw a new one", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00", behavior: "later" });
    const early = client.wms.getMap(map("red"));
    red.send({ type: "square:invalidate", area: { layer: "red" } });
    const late = client.wms.getMap(map("red"));
    await Promise.all([early, late]);
    expect(await drawn(red)).toBe(2);
    await client.wms.getMap(map("red"));
    expect(await drawn(red)).toBe(2);
  });
});

describe("the same request at the same time", () => {
  it("is drawn once, and gives each an image", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00", behavior: "later" });
    const maps = await Promise.all([1, 2, 3].map(() => client.wms.getMap(map("red"))));
    for (const { image } of maps) {
      expect(await pixel(image)).toEqual(RED);
      image.close();
    }
    expect(await drawn(red)).toBe(1);
  });

  it("is drawn for each with cache: false", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00", behavior: "later" });
    await Promise.all([1, 2].map(() => client.wms.getMap({ ...map("red"), cache: false })));
    expect(await drawn(red)).toBe(2);
  });

  it("goes on when only one of them is aborted or out of time", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00", behavior: "later" });
    const abort = new AbortController();
    const aborted = client.wms.getMap({ ...map("red"), signal: abort.signal });
    const late = client.wms.getMap({ ...map("red"), timeoutMs: 20 });
    const kept = client.wms.getMap(map("red"));
    abort.abort(new Error("moved on"));
    await expect(aborted).rejects.toThrow("moved on");
    await expect(late).rejects.toMatchObject({ code: "Timeout" });
    expect(await pixel((await kept).image)).toEqual(RED);
    expect(await drawn(red)).toBe(1);
  });

  it("stops when all of them are aborted", async () => {
    const client = await start();
    const slow = await addSquare(client, { name: "slow", color: "#f00", behavior: "hang" });
    const aborts = [new AbortController(), new AbortController()];
    const maps = aborts.map(({ signal }) => client.wms.getMap({ ...map("slow"), signal }));
    const settled = Promise.allSettled(maps);
    const stopped = async () => (await slow.request({ type: "square:heard" })).aborted;
    aborts[0]?.abort();
    expect(await stopped()).toBe(0);
    aborts[1]?.abort();
    expect(await stopped()).toBe(1);
    await settled;
  });

  it("has a time limit of its own for each with draw-rest", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    await addSquare(client, { name: "red", color: "#f00" });
    await addSquare(client, { name: "late", color: "#00f", behavior: "later" });
    const [short, long] = await Promise.all([
      client.wms.getMap({ ...map("red", "late"), timeoutMs: 50 }),
      client.wms.getMap(map("red", "late")),
    ]);
    expect(short.failed).toMatchObject([{ code: "Timeout", layer: "late" }]);
    expect(await pixel(short.image)).toEqual(RED);
    expect(long.failed).toEqual([]);
    expect(await pixel(long.image)).toEqual(BLUE);
  });
});

describe("a drawing", () => {
  it("does not abort a plugin that is done", async () => {
    const client = await start();
    const red = await addSquare(client, { name: "red", color: "#f00" });
    await client.wms.getMap(map("red"));
    await client.wms.getMap({ ...map("red"), cache: false });
    expect(await red.request({ type: "square:heard" })).toMatchObject({ drawn: 2, aborted: 0 });
  });

  it("that has failed is not joined by a later request", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    const bad = await addSquare(client, { name: "bad", color: "#f00", behavior: "throw" });
    await addSquare(client, { name: "late", color: "#00f", behavior: "later" });
    const early = client.wms.getMap(map("bad", "late"));
    // The answer comes after the first layer has failed, and before the second is done.
    expect(await drawn(bad)).toBe(1);
    const late = client.wms.getMap(map("bad", "late"));
    await Promise.all([early, late]);
    expect(await drawn(bad)).toBe(2);
  });
});

describe("a cache of one's own", () => {
  const url = pluginUrl("map-cache");

  it.each(["map-cache", "map-class"])("is loaded from a URL: %s", async (name) => {
    const failed = vi.fn();
    const client = await start({ cache: { url: pluginUrl(name) } }, failed);
    const red = await addSquare(client, { name: "red", color: "#f00" });
    // Maps do not wait for the cache to load, so the first can be drawn without it.
    await vi.waitFor(async () => {
      const before = await drawn(red);
      expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(RED);
      expect(await drawn(red)).toBe(before);
    });
    red.send({ type: "square:color", color: "#00f" });
    expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(BLUE);
    expect(failed).not.toHaveBeenCalled();
  });

  it.each(["load", "get", "set", "entries"] as const)(
    "that fails is reported, and maps go on without it: %s",
    async (fault) => {
      const failed = vi.fn();
      const client = await start({ cache: { url, options: { fault } } }, failed);
      const red = await addSquare(client, { name: "red", color: "#f00" });
      await vi.waitFor(async () => {
        await client.wms.getMap(map("red"));
        red.send({ type: "square:invalidate", area: { layer: "red" } });
        await drawn(red);
        expect(failed).toHaveBeenCalled();
      });
      expect(await pixel((await client.wms.getMap(map("red"))).image)).toEqual(RED);
      expect(failed).toHaveBeenCalledOnce();
      expect(failed.mock.calls[0]?.[0]).toMatchObject({ code: "CacheFailed" });
      expect(String(failed.mock.calls[0]?.[0])).toContain(`broken ${fault}`);
    },
  );

  it("that does not exist is reported", async () => {
    const failed = vi.fn();
    await start({ cache: { url: pluginUrl("missing") } }, failed);
    await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
    expect(failed.mock.calls[0]?.[0]).toMatchObject({ code: "CacheFailed" });
  });
});
