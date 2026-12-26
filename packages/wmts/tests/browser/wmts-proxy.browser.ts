import type { MapWorker } from "@map-worker/core";
import { wms } from "@map-worker/wms";
import { layersOf } from "@wmts-ts/parser";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { WmtsProxyContract } from "../../examples/wmts-proxy.js";
import type { WmtsClient, WmtsLayers } from "../../src/index.js";
import { start } from "./helpers.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("../../examples/wmts-proxy.ts", here).href;
const server = new URL("/fake-wmts/capabilities.xml", here).href;

/** Half of the width of the world in web mercator, in meters. */
const HALF = 20037508.342789244;

interface Proxied {
  readonly worker: MapWorker;
  readonly client: WmtsClient;
  readonly layers: WmtsLayers<WmtsProxyContract>;
}

async function proxy(): Promise<Proxied> {
  const { worker, client } = await start();
  const plugin = await worker.addPlugin<WmtsProxyContract>({
    url,
    options: { url: server, prefix: "far:" },
  });
  const layers = await client.addLayers(plugin);
  const maps = await worker.addProtocol(wms());
  await maps.addLayers(plugin);
  return { worker, client, layers };
}

async function pixel(image: ImageBitmap, x: number, y: number): Promise<readonly number[]> {
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(image, 0, 0);
  return [...context.getImageData(x, y, 1, 1).data];
}

describe("the example of a proxy", () => {
  it("has the layers of the server, in the systems that are known", async () => {
    const { client } = await proxy();
    const layers = layersOf(await client.getCapabilities());
    expect(layers.map(({ Identifier }) => Identifier.value)).toEqual(["far:roads", "far:broken"]);
    expect(layers[0]).toMatchObject({
      Title: [{ value: "roads of all" }],
      Style: [{ Identifier: { value: "red" } }],
      InfoFormat: ["text/plain"],
    });
  });

  it("gives a tile of the server as it is, and one with more pixels from the next level", async () => {
    const { client } = await proxy();
    const tile = { layer: "far:roads", z: 1, x: 1, y: 0 };
    const image = await client.getTile(tile);
    expect(await pixel(image, 0, 0)).toEqual([100, 60, 0, 255]);
    expect(await pixel(image, 255, 255)).toEqual([100, 60, 0, 255]);
    const sharp = await client.getTile({ ...tile, pixelRatio: 2 });
    expect(await pixel(sharp, 0, 0)).toEqual([200, 120, 0, 255]);
    expect(await pixel(sharp, 511, 511)).toEqual([200, 180, 60, 255]);
  });

  it("puts tiles together for any other box, without a gap", async () => {
    const { worker } = await proxy();
    const maps = await worker.addProtocol(wms());
    const again = await worker.addPlugin<WmtsProxyContract>({
      url,
      options: { url: server, prefix: "again:" },
    });
    await maps.addLayers(again);
    const { image } = await maps.getMap({
      layers: ["again:roads"],
      crs: "EPSG:3857",
      // The upper half of it is north of the world.
      bbox: [-HALF / 3, 0, HALF / 3, 2 * HALF],
      width: 170,
      height: 510,
    });
    expect(await pixel(image, 80, 20)).toEqual([0, 0, 0, 0]);
    const colors = await Promise.all([10, 160].map((x) => pixel(image, x, 500)));
    expect(colors).toEqual([
      [100, 0, 0, 255],
      [100, 60, 0, 255],
    ]);
    for (const x of [84, 85, 86]) {
      expect((await pixel(image, x, 500))[3]).toBe(255);
    }
  });

  it("gives the error of the server", async () => {
    const { client } = await proxy();
    await expect(client.getTile({ layer: "far:broken", z: 0, x: 0, y: 0 })).rejects.toMatchObject({
      code: "PluginFailed",
      message: expect.stringContaining("out of order"),
    });
  });

  it("passes on what is at a pixel, as the server says it", async () => {
    const { layers } = await proxy();
    const answers = await layers.getFeatureInfo({
      layer: "far:roads",
      z: 1,
      x: 1,
      y: 0,
      infoFormat: "text/plain",
      i: 120,
      j: 80,
    });
    expectTypeOf(answers[0]?.content).toEqualTypeOf<string | undefined>();
    expect(answers[0]?.content).toBe("/roads/red/L1/1/0/120/80.txt");
  });
});
