import { MapWorker, type PluginHandle } from "@map-worker/core";
import { wms } from "@map-worker/wms";
import { nasaArctic, tileBox, type TileGrid, webMercatorQuad } from "@wmts-ts/grid";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

import {
  type GetTileOptions,
  type OneLayerTileOptions,
  xyz,
  type XyzClient,
  type XyzOptions,
} from "../../src/index.js";
import type { PaintContract } from "./paint-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./paint.ts", here).href;

interface Started {
  readonly worker: MapWorker;
  readonly plugin: PluginHandle<PaintContract>;
  readonly client: XyzClient;
}

const WEB = { roads: ["EPSG:3857"] };

async function start(
  options?: XyzOptions,
  layers: PaintContract["options"] = WEB,
): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugin = await worker.addPlugin<PaintContract>({ url, options: layers });
  const client = await worker.addProtocol(xyz(options));
  await client.addLayers(plugin);
  return { worker, plugin, client };
}

const seen = (plugin: PluginHandle<PaintContract>) => plugin.request({ type: "paint:seen" });

const tile = { layer: "roads", z: 5, x: 16, y: 10 } as const;

async function pixel(image: ImageBitmap | Blob, x: number): Promise<readonly number[]> {
  const bitmap = image instanceof Blob ? await createImageBitmap(image) : image;
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(bitmap, 0, 0);
  return [...context.getImageData(x, 1, 1, 1).data];
}

describe("getTile", () => {
  it("draws the box of the tile in web mercator", async () => {
    const { plugin, client } = await start();
    const image = await client.getTile(tile);
    expectTypeOf(image).toEqualTypeOf<ImageBitmap>();
    expect([image.width, image.height]).toEqual([256, 256]);
    expect(await pixel(image, 1)).toEqual([255, 0, 0, 255]);
    expect(await pixel(image, 200)).toEqual([0, 0, 0, 0]);
    expect(await seen(plugin)).toEqual([
      {
        layer: "roads",
        crs: "EPSG:3857",
        bbox: tileBox(webMercatorQuad, { level: "5", column: 16, row: 10 }),
        width: 256,
        height: 256,
        pixelRatio: 1,
      },
    ]);
  });

  it("has a larger image for a screen with more pixels", async () => {
    const { plugin, client } = await start();
    const image = await client.getTile({ ...tile, pixelRatio: 1.5 });
    expect([image.width, image.height]).toEqual([384, 384]);
    expect(await seen(plugin)).toMatchObject([{ width: 384, height: 384, pixelRatio: 1.5 }]);
  });

  it("takes a style, a background and a format", async () => {
    const { plugin, client } = await start();
    const options = { ...tile, style: "night", bgcolor: "#0000ff", format: "image/png" } as const;
    const image = await client.getTile(options);
    expectTypeOf(image).toEqualTypeOf<Blob>();
    expect(image.type).toBe("image/png");
    expect(await pixel(image, 200)).toEqual([0, 0, 255, 255]);
    expect(await seen(plugin)).toMatchObject([{ style: "night" }]);
    await expect(client.getTile({ ...tile, style: "dusk" })).rejects.toMatchObject({
      code: "StyleNotDefined",
    });
  });

  it("can be without texts", async () => {
    const { plugin, client } = await start();
    await client.getTile({ ...tile, labels: false });
    expect(await seen(plugin)).toMatchObject([{ labels: false }]);
  });

  it("stacks several layers in one image, the first at the bottom", async () => {
    const both = { roads: ["EPSG:3857"], blue: ["EPSG:3857"] };
    const { plugin, client } = await start({}, both);
    const { layer: _layer, ...place } = tile;
    const image = await client.getTile({
      ...place,
      layers: ["roads", "blue"],
      styles: ["night", ""],
    });
    // The right half is empty in "roads", and "blue" fills all of it.
    expect(await pixel(image, 1)).toEqual([0, 0, 255, 255]);
    expect(await pixel(image, 200)).toEqual([0, 0, 255, 255]);
    const below = await client.getTile({ ...place, layers: ["blue", "roads"] });
    expect(await pixel(below, 1)).toEqual([255, 0, 0, 255]);
    expect(await pixel(below, 200)).toEqual([0, 0, 255, 255]);
    expect((await seen(plugin)).map(({ layer, style }) => [layer, style])).toEqual([
      ["roads", "night"],
      ["blue", undefined],
      ["blue", undefined],
      ["roads", undefined],
    ]);
    // @ts-expect-error -- It is one or the other.
    const never = (): GetTileOptions => ({ ...tile, layers: ["blue"] });
    expect(never).toBeTypeOf("function");
  });

  it.each([{ layers: [] }, { layers: ["roads"], styles: ["night", "night"] }])(
    "rejects %o without asking the worker",
    async (more) => {
      const { client } = await start();
      const { layer: _layer, ...place } = tile;
      await expect(client.getTile({ ...place, ...more })).rejects.toBeInstanceOf(RangeError);
    },
  );

  it.each<Partial<OneLayerTileOptions>>([
    { z: 25 },
    { x: 32 },
    { y: -1 },
    { x: 0.5 },
    { pixelRatio: 0 },
    { pixelRatio: Number.POSITIVE_INFINITY },
    { bgcolor: "red" },
    { timeoutMs: -1 },
  ])("rejects %o without asking the worker", async (more) => {
    const { plugin, client } = await start();
    await expect(
      client.getTile({ ...tile, ...more } as OneLayerTileOptions),
    ).rejects.toBeInstanceOf(RangeError);
    expect(await seen(plugin)).toEqual([]);
  });

  it("can be aborted, and has a time limit", async () => {
    const { client } = await start({ timeoutMs: 30 }, { slow: ["EPSG:3857"] });
    const slow = { ...tile, layer: "slow" };
    await expect(client.getTile(slow)).rejects.toMatchObject({ code: "Timeout" });
    const abort = new AbortController();
    const drawing = client.getTile({ ...slow, timeoutMs: 10_000, signal: abort.signal });
    abort.abort(new Error("moved on"));
    await expect(drawing).rejects.toThrow("moved on");
  });
});

/** The same tile as a map of WMS. */
const mapOf = (x: number) => ({
  layers: ["roads"],
  crs: "EPSG:3857",
  bbox: tileBox(webMercatorQuad, { level: "5", column: x, row: 10 }),
  width: 256,
  height: 256,
});

describe("the client", () => {
  it("says which images of its layers are outdated", async () => {
    const { plugin, client } = await start();
    const outdated = vi.fn();
    const stop = client.on("outdated", outdated);
    await plugin.request({ type: "paint:layers", layers: {} });
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "roads" });
    stop();
  });
});

describe("the cache", () => {
  it("has the images of XYZ for WMS too, and the other way around", async () => {
    const { worker, plugin, client } = await start();
    const maps = await worker.addProtocol(wms());
    await maps.addLayers(plugin);
    await client.getTile(tile);
    await maps.getMap(mapOf(16));
    expect(await seen(plugin)).toHaveLength(1);
    await maps.getMap(mapOf(17));
    await client.getTile({ ...tile, x: 17 });
    expect(await seen(plugin)).toHaveLength(2);
    await client.getTile({ ...tile, cache: false });
    expect(await seen(plugin)).toHaveLength(3);
  });
});

describe("a grid", () => {
  it("can be any other, also a polar one", async () => {
    const { plugin, client } = await start({ grid: nasaArctic }, { ice: ["EPSG:3413"] });
    const image = await client.getTile({ layer: "ice", z: 0, x: 1, y: 0 });
    expect(image.width).toBe(512);
    expect(await seen(plugin)).toMatchObject([
      { crs: "EPSG:3413", bbox: [0, 0, 4194304, 4194304], width: 512 },
    ]);
  });

  it("can have names for its levels, and tiles that are not square", async () => {
    const grid: TileGrid = {
      id: "mine",
      crs: "EPSG:2154",
      levels: [{ id: "far", resolution: 2, corner: [0, 0], tileSize: [100, 50], size: [1, 1] }],
    };
    const { plugin, client } = await start({ grid }, { roads: ["EPSG:2154"] });
    const image = await client.getTile({ layer: "roads", level: "far", column: 0, row: 0 });
    expect([image.width, image.height]).toEqual([100, 50]);
    // The same tile, by the position of its level.
    await client.getTile({ layer: "roads", z: 0, x: 0, y: 0 });
    expect(await seen(plugin)).toHaveLength(1);
    // @ts-expect-error -- It is one or the other.
    expectTypeOf({ layer: "roads", level: "far", x: 0, y: 0 }).toExtend<GetTileOptions>();
  });

  it("of web mercator has the zoom of all maps as z, wherever it starts", async () => {
    const levels = webMercatorQuad.levels
      .slice(5)
      .map((level) => ({ ...level, id: `L${level.id}` }));
    const { plugin, client } = await start({ grid: { ...webMercatorQuad, id: "late", levels } });
    await client.getTile(tile);
    expect(await seen(plugin)).toMatchObject([
      { bbox: tileBox(webMercatorQuad, { z: 5, x: 16, y: 10 }) },
    ]);
    await expect(client.getTile({ ...tile, z: 0 })).rejects.toBeInstanceOf(RangeError);
  });

  it("is refused for a plugin that has no layer in its CRS, and other protocols go on", async () => {
    const { worker, client } = await start();
    const options = { ice: ["EPSG:3413"] };
    const ice = await worker.addPlugin<PaintContract>({ url, options });
    const error = await client.addLayers(ice).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: "InvalidCRS" });
    expect(String(error)).toContain("EPSG:3413");
    expect(String(error)).toContain("EPSG:3857");
    await client.getTile(tile);
    const polar = await worker.addProtocol(xyz({ grid: nasaArctic }));
    await polar.addLayers(ice);
    await polar.getTile({ layer: "ice", z: 0, x: 0, y: 0 });
  });

  it("only refuses the tiles of a layer without its CRS, when the plugin has others", async () => {
    const { client } = await start({}, { ...WEB, ice: ["EPSG:3413"] });
    await client.getTile(tile);
    await expect(client.getTile({ ...tile, layer: "ice" })).rejects.toMatchObject({
      code: "InvalidCRS",
      layer: "ice",
    });
  });
});

describe("addLayers", () => {
  it("follows the layers of a plugin, also of one that has none yet, until it is undone", async () => {
    const { worker, client } = await start();
    const plugin = await worker.addPlugin<PaintContract>({ url, options: {} });
    const layers = await client.addLayers(plugin);
    await plugin.request({ type: "paint:layers", layers: { rails: ["EPSG:3857"] } });
    await client.getTile({ ...tile, layer: "rails" });
    await layers.remove();
    await expect(client.getTile({ ...tile, layer: "rails" })).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
  });
});
