import { MapWorker, type PluginHandle } from "@map-worker/core";
import { type Tile, tileBox, tilesAround, webMercatorQuad } from "@wmts-ts/grid";
import { describe, expect, it, onTestFinished } from "vitest";

import { xyz, type XyzClient, type XyzOptions } from "../../src/index.js";
import type { PaintContract } from "./paint-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./paint.ts", here).href;

interface Started {
  readonly client: XyzClient;
  /** What was drawn, once nothing is drawn any more. Asking for it stops the drawing. */
  readonly drawn: () => ReturnType<typeof seen>;
}

const seen = (plugin: PluginHandle<PaintContract>) => plugin.request({ type: "paint:seen" });
const wait = async (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function start(options: XyzOptions): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const layers = { roads: ["EPSG:3857"], blue: ["EPSG:3857"] };
  const plugin = await worker.addPlugin<PaintContract>({ url, options: layers });
  const client = await worker.addProtocol(xyz(options));
  await client.addLayers(plugin);
  const drawn = async (): ReturnType<typeof seen> => {
    for (let count = -1; ;) {
      await wait(500);
      const all = await seen(plugin);
      if (all.length === count) return all;
      count = all.length;
    }
  };
  return { client, drawn };
}

const place = { z: 5, x: 16, y: 10 } as const;
const tile = { layer: "roads", ...place } as const;
const boxOf = (at: Tile) => tileBox(webMercatorQuad, at);
const boxesAround = (at: Tile) => tilesAround(webMercatorQuad, at).map(boxOf);

describe("drawAhead", () => {
  it("is off unless it is asked for", async () => {
    const { client, drawn } = await start({});
    await client.getTile(tile);
    expect(await drawn()).toHaveLength(1);
  });

  it("draws the tiles around one, with the same options, so that they are there", async () => {
    const { client, drawn } = await start({ drawAhead: true });
    const options = { ...tile, style: "night", pixelRatio: 2, labels: false };
    await client.getTile(options);
    const all = await drawn();
    expect(all.map(({ bbox }) => bbox)).toEqual([boxOf(place), ...boxesAround(place)]);
    for (const request of all) {
      const { layer, style, labels, ...size } = request;
      expect({ layer, style, labels }).toEqual({ layer: "roads", style: "night", labels: false });
      expect(size).toMatchObject({ width: 512, pixelRatio: 2 });
    }
    // Its own neighbours are new in the east only.
    await client.getTile({ ...options, x: 17 });
    const more = (await drawn()).slice(9).map(({ bbox }) => bbox);
    expect(more).toEqual([9, 10, 11].map((y) => boxOf({ z: 5, x: 18, y })));
  });

  it("stops at the edge of the grid", async () => {
    const { client, drawn } = await start({ drawAhead: true });
    await client.getTile({ ...tile, z: 1, x: 0, y: 0 });
    expect(await drawn()).toHaveLength(4);
  });

  it("forgets the tiles of a level that is left, but not those of other layers", async () => {
    const { client, drawn } = await start({ drawAhead: true });
    const next = { z: 6, x: 32, y: 20 };
    await Promise.all([
      client.getTile(tile),
      client.getTile({ ...tile, layer: "blue" }),
      client.getTile({ ...tile, ...next }),
    ]);
    const all = await drawn();
    const boxesOf = (name: string) =>
      all.filter(({ layer }) => layer === name).map(({ bbox }) => bbox);
    expect(boxesOf("blue")).toEqual([boxOf(place), ...boxesAround(place)]);
    expect(boxesOf("roads")).toEqual([boxOf(place), boxOf(next), ...boxesAround(next)]);
  });
});
