import { wms } from "@map-worker/wms";
import { xyz } from "@map-worker/xyz";
import { nasaArctic, tileBox, utmQuad, webMercatorQuad } from "@wmts-ts/grid";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { GetTileOptions, OneLayerTileOptions } from "../../src/index.js";
import { add, ICE, ROADS, seen, start, tile } from "./helpers.js";

const BOTH = [webMercatorQuad, nasaArctic];

describe("getTile", () => {
  it("draws the box of the tile, in web mercator by default", async () => {
    const started = await start();
    const { plugin } = await add(started, [ROADS]);
    const image = await started.client.getTile(tile);
    expectTypeOf(image).toEqualTypeOf<ImageBitmap>();
    expect([image.width, image.height]).toEqual([256, 256]);
    await started.client.getTile({ layer: "roads", level: "5", column: 16, row: 10 });
    expect(await seen(plugin)).toEqual([
      {
        layer: "roads",
        crs: "EPSG:3857",
        bbox: tileBox(webMercatorQuad, { z: 5, x: 16, y: 10 }),
        width: 256,
        height: 256,
        pixelRatio: 1,
      },
    ]);
  });

  it("has the same options as XYZ", async () => {
    const started = await start();
    const names = [{ name: "night" }];
    const { plugin } = await add(started, [
      { ...ROADS, styles: names },
      { ...ROADS, name: "rails" },
    ]);
    const { layer: _layer, ...place } = tile;
    const image = await started.client.getTile({
      ...place,
      layers: ["rails", "roads"],
      styles: ["", "night"],
      pixelRatio: 1.5,
      format: "image/png",
      time: "2026",
      labels: false,
    });
    expectTypeOf(image).toEqualTypeOf<Blob>();
    expect(image.type).toBe("image/png");
    expect(await seen(plugin)).toMatchObject([
      { layer: "rails", width: 384, pixelRatio: 1.5, time: "2026", labels: false },
      { layer: "roads", style: "night" },
    ]);
    // @ts-expect-error -- It is one or the other.
    expectTypeOf({ ...tile, layers: ["rails"] }).toExtend<GetTileOptions>();
  });

  it("needs the name of the grid when there are several", async () => {
    const started = await start();
    const { client } = started;
    await add(started, [ROADS, ICE], { grids: BOTH });
    await expect(client.getTile(tile)).rejects.toThrow(/WebMercatorQuad.*NasaArctic/);
    await expect(client.getTile({ ...tile, grid: "nope" })).rejects.toBeInstanceOf(RangeError);
    await client.getTile({ ...tile, grid: webMercatorQuad.id });
    const image = await client.getTile({ layer: "ice", grid: nasaArctic.id, z: 0, x: 1, y: 0 });
    expect(image.width).toBe(512);
    await expect(
      client.getTile({ ...tile, layer: "ice", grid: webMercatorQuad.id }),
    ).rejects.toMatchObject({
      code: "InvalidCRS",
      layer: "ice",
    });
  });

  it("takes z as the position of a level, also where the first one is not called 0", async () => {
    const started = await start();
    const utm = utmQuad(33);
    const { plugin } = await add(started, [{ name: "city", crs: [utm.crs] }], { grids: [utm] });
    const { client } = started;
    await client.getTile({ layer: "city", z: 0, x: 0, y: 1 });
    // It is the same tile, so nothing is drawn again.
    await client.getTile({ layer: "city", level: "1", column: 0, row: 1 });
    expect(await seen(plugin)).toMatchObject([
      { crs: "EPSG:32633", bbox: tileBox(utm, { level: "1", column: 0, row: 1 }) },
    ]);
    for (const wrong of [
      { level: "0", column: 0, row: 0 },
      { z: 24, x: 0, y: 0 },
    ]) {
      await expect(client.getTile({ layer: "city", ...wrong })).rejects.toBeInstanceOf(RangeError);
    }
  });

  it("only has a layer in the grids that it was added with", async () => {
    const started = await start();
    const everywhere = ["EPSG:3857", "EPSG:3413"];
    await add(started, [{ name: "polar", crs: everywhere, layers: [{ name: "inner" }] }], {
      grids: [nasaArctic],
    });
    await add(started, [ROADS]);
    const options = { grid: webMercatorQuad.id, z: 0, x: 0, y: 0 };
    for (const layer of ["polar", "inner"]) {
      await expect(started.client.getTile({ ...options, layer })).rejects.toMatchObject({
        code: "InvalidCRS",
        layer,
      });
    }
    await started.client.getTile({ ...options, layer: "roads" });
  });

  it.each<Partial<OneLayerTileOptions>>([
    { z: 25 },
    { x: 32 },
    { y: -1 },
    { pixelRatio: 0 },
    { bgcolor: "red" },
    { timeoutMs: -1 },
  ])("rejects %o without asking the worker", async (more) => {
    const started = await start();
    const { plugin } = await add(started, [ROADS]);
    const options = { ...tile, ...more } as OneLayerTileOptions;
    await expect(started.client.getTile(options)).rejects.toBeInstanceOf(RangeError);
    expect(await seen(plugin)).toEqual([]);
  });

  it("can be aborted, and has a time limit", async () => {
    const started = await start({ timeoutMs: 30 });
    await add(started, [{ ...ROADS, name: "slow" }]);
    const slow = { ...tile, layer: "slow" };
    await expect(started.client.getTile(slow)).rejects.toMatchObject({ code: "Timeout" });
    const abort = new AbortController();
    const drawing = started.client.getTile({ ...slow, timeoutMs: 10_000, signal: abort.signal });
    abort.abort(new Error("moved on"));
    await expect(drawing).rejects.toThrow("moved on");
  });

  it("shares the cache with WMS and XYZ", async () => {
    const started = await start();
    const { plugin } = await add(started, [ROADS]);
    const tiles = await started.worker.addProtocol(xyz());
    const maps = await started.worker.addProtocol(wms());
    await tiles.addLayers(plugin);
    await maps.addLayers(plugin);
    await started.client.getTile(tile);
    await tiles.getTile(tile);
    const bbox = tileBox(webMercatorQuad, { z: 5, x: 16, y: 10 });
    await maps.getMap({ layers: ["roads"], crs: "EPSG:3857", bbox, width: 256, height: 256 });
    expect(await seen(plugin)).toHaveLength(1);
  });
});
