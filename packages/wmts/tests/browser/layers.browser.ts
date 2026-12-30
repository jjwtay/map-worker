import {
  canadianNad83Lcc,
  europeanEtrs89LaeaQuad,
  nasaArctic,
  tileGrid,
  upsAntarcticWgs84Quad,
  upsArcticWgs84Quad,
  utmQuad,
  webMercatorQuad,
  worldCrs84Quad,
  worldMercatorWgs84Quad,
} from "@wmts-ts/grid";
import { buildCapabilities, layersOf, parseCapabilities, tileGridOf } from "@wmts-ts/parser";
import type { Capabilities } from "@wmts-ts/wmts100";
import { domParserAdapter } from "@xmlez/adapter-domparser";
import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { add, ICE, ROADS, start, tile, url } from "./helpers.js";
import type { PaintContract } from "./paint-contract.js";

const BOTH = [webMercatorQuad, nasaArctic];

describe("addLayers", () => {
  it("is refused when no layer has the CRS of a grid, and says what to do", async () => {
    const started = await start();
    const error = await add(started, [ICE]).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: "InvalidCRS" });
    expect(String(error)).toMatch(/EPSG:3413.*EPSG:3857.*grids/);
    await add(started, [{ ...ICE, name: "more ice" }], { grids: BOTH });
  });

  it("takes a plugin without layers, and follows it", async () => {
    const started = await start();
    const { plugin, layers } = await add(started, []);
    await plugin.request({ type: "paint:layers", layers: [ROADS] });
    await started.client.getTile(tile);
    await layers.remove();
    await expect(started.client.getTile(tile)).rejects.toBeInstanceOf(RangeError);
  });

  it("refuses no grids, and two that have the same name", async () => {
    const { worker, client } = await start();
    const load = (name: string) =>
      worker.addPlugin<PaintContract>({ url, options: [{ ...ROADS, name }] });
    const [roads, rails] = [await load("roads"), await load("rails")];
    await expect(client.addLayers(roads, { grids: [] })).rejects.toBeInstanceOf(RangeError);
    const other = { ...webMercatorQuad, levels: webMercatorQuad.levels.slice(1) };
    const grids = [webMercatorQuad, other];
    await expect(client.addLayers(roads, { grids })).rejects.toThrow("WebMercatorQuad");
    await client.addLayers(roads);
    await expect(client.addLayers(rails, { grids: [other] })).rejects.toThrow("WebMercatorQuad");
    // Its own grids are replaced.
    await client.addLayers(roads, { grids: [other] });
    await expect(client.getTile({ ...tile, z: 0, x: 0, y: 0 })).rejects.toBeInstanceOf(RangeError);
    await client.getTile(tile);
  });

  it("forgets the grids of a plugin that was removed from the worker", async () => {
    const started = await start();
    await add(started, [ROADS]);
    const { plugin } = await add(started, [ICE], { grids: [nasaArctic] });
    await expect(started.client.getTile(tile)).rejects.toBeInstanceOf(RangeError);
    await plugin.remove();
    await started.client.getTile(tile);
  });
});

describe("the events", () => {
  it("say what is outdated, and that there are other layers", async () => {
    const started = await start();
    const { plugin } = await add(started, [ROADS]);
    const [outdated, changed] = [vi.fn(), vi.fn()];
    started.client.on("outdated", outdated);
    const stop = started.client.on("capabilities", changed);
    await plugin.request({ type: "paint:layers", layers: [] });
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "roads" });
    expect(changed).toHaveBeenCalledExactlyOnceWith({ updateSequence: "2" });
    stop();
    await plugin.request({ type: "paint:layers", layers: [ROADS] });
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe("getCapabilities", () => {
  it("has the layers with their grids, and can be written as XML and used", async () => {
    const started = await start({ title: "Mine" });
    const roads = {
      ...ROADS,
      title: "Roads",
      bounds: [5, 47, 15, 55],
      styles: [{ name: "night", title: "Night" }],
      layers: [{ name: "paths", styles: [{ name: "thin" }] }],
    } as const;
    await add(started, [roads, ICE], {
      grids: BOTH,
      capabilities: { roads: { Abstract: [{ value: "All of them" }] } },
    });
    // Nothing can ask for it, since it is in no grid.
    await add(
      started,
      [ROADS, { name: "lost", crs: ["EPSG:2154"] }].map((layer) => ({
        ...layer,
        name: `${layer.name}2`,
      })),
    );
    const capabilities = await started.client.getCapabilities();
    expectTypeOf(capabilities).toEqualTypeOf<Capabilities>();
    expect(capabilities).toMatchObject({
      kind: "Capabilities",
      version: "1.0.0",
      updateSequence: "2",
      ServiceIdentification: { Title: [{ value: "Mine" }], ServiceType: { value: "OGC WMTS" } },
    });
    const layers = layersOf(capabilities);
    expect(layers.map(({ Identifier }) => Identifier.value)).toEqual([
      "roads",
      "paths",
      "ice",
      "roads2",
    ]);
    expect(layers[0]).toEqual({
      kind: "Layer",
      Identifier: { value: "roads" },
      Title: [{ value: "Roads" }],
      Abstract: [{ value: "All of them" }],
      BoundingBox: [{ kind: "WGS84BoundingBox", LowerCorner: [5, 47], UpperCorner: [15, 55] }],
      Style: [{ kind: "Style", Identifier: { value: "night" }, Title: [{ value: "Night" }] }],
      Format: ["image/png"],
      InfoFormat: ["application/x-seen", "text/html"],
      TileMatrixSetLink: [{ kind: "TileMatrixSetLink", TileMatrixSet: webMercatorQuad.id }],
    });
    expect(layers[1]?.Style.map(({ Identifier }) => Identifier.value)).toEqual(["night", "thin"]);
    // A layer without styles has one without a name, which `getTile` takes as well.
    expect(layers[2]?.Style).toEqual([
      { kind: "Style", Identifier: { value: "" }, isDefault: true },
    ]);
    expect(layers[2]?.InfoFormat).toBeUndefined();
    expect(
      capabilities.Contents?.TileMatrixSet?.map(({ Identifier }) => Identifier?.value),
    ).toEqual(BOTH.map(({ id }) => id));

    const reports: unknown[] = [];
    const xml = buildCapabilities(capabilities, domParserAdapter);
    const read = parseCapabilities(xml, domParserAdapter, { onReport: (one) => reports.push(one) });
    expect(reports).toEqual([]);
    const grid = tileGridOf(read, nasaArctic.id);
    expect(grid.crs).toBe("EPSG:3413");
    expect(grid.levels[0]?.corner).toEqual([-4194304, 4194304]);
  });

  it("has the grids of the OGC, and they are the same when a client has read them", async () => {
    const started = await start();
    const grids = [
      worldCrs84Quad,
      worldMercatorWgs84Quad,
      upsArcticWgs84Quad,
      upsAntarcticWgs84Quad,
      utmQuad(33),
      europeanEtrs89LaeaQuad,
      canadianNad83Lcc,
    ];
    await add(started, [{ name: "all", crs: grids.map(({ crs }) => crs) }], { grids });
    const capabilities = await started.client.getCapabilities();
    const [layer] = layersOf(capabilities);
    expect(layer?.TileMatrixSetLink.map(({ TileMatrixSet }) => TileMatrixSet)).toEqual(
      grids.map(({ id }) => id),
    );
    const read = parseCapabilities(
      buildCapabilities(capabilities, domParserAdapter),
      domParserAdapter,
    );
    for (const grid of grids) {
      const { crs, levels } = tileGridOf(read, grid.id);
      expect(crs).toBe(grid.crs);
      expect(levels.map(({ id, size }) => [id, ...size])).toEqual(
        grid.levels.map(({ id, size }) => [id, ...size]),
      );
      for (const [index, { corner, resolution }] of levels.entries()) {
        // The documents have y first for some of them, and scales in place of resolutions.
        expect(corner).toEqual(grid.levels[index]?.corner);
        expect(resolution / (grid.levels[index]?.resolution ?? 0)).toBeCloseTo(1, 9);
      }
    }
  });

  it("is empty without layers", async () => {
    const { client } = await start();
    expect(layersOf(await client.getCapabilities())).toEqual([]);
  });

  it("needs to know a CRS that is not of EPSG, and tiles do not", async () => {
    const started = await start();
    const mine = tileGrid({
      id: "mine",
      crs: "MY:1",
      bounds: [0, 0, 1000, 1000],
      tileSize: [256, 256],
      levels: 2,
    });
    await add(started, [{ name: "plan", crs: ["MY:1"] }], { grids: [mine] });
    await started.client.getTile({ layer: "plan", z: 0, x: 0, y: 0 });
    await expect(started.client.getCapabilities()).rejects.toThrow("MY:1");
    const crs = { "MY:1": { axisOrder: "east-north", metersPerUnit: 1 } } as const;
    const { Contents } = await started.client.getCapabilities({ crs });
    expect(Contents?.TileMatrixSet?.[0]?.TileMatrix[0]?.TopLeftCorner).toEqual([0, 1000]);
  });
});
