import {
  nasaArctic,
  type Tile,
  tileBox,
  type TileGrid,
  tilesAround,
  webMercatorQuad,
} from "@wmts-ts/grid";
import { describe, expect, it } from "vitest";

import { add, ICE, ROADS, seen, start, tile } from "./helpers.js";

const place = { z: 5, x: 16, y: 10 } as const;
const BOTH = [webMercatorQuad, nasaArctic];

/** What was drawn, once nothing is drawn any more. Asking for it stops the drawing. */
async function drawn(
  plugin: Parameters<typeof seen>[0],
): Promise<readonly { readonly layer: string; readonly bbox: readonly number[] }[]> {
  for (let count = -1; ;) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const all = await seen(plugin);
    if (all.length === count) return all;
    count = all.length;
  }
}

/** The boxes of a tile and of those around it. */
const boxes = (grid: TileGrid, at: Tile) =>
  [at, ...tilesAround(grid, at)].map((one) => tileBox(grid, one));

describe("drawAhead", () => {
  it("is off unless it is asked for", async () => {
    const started = await start();
    const { plugin } = await add(started, [ROADS]);
    await started.client.getTile(tile);
    expect(await drawn(plugin)).toHaveLength(1);
  });

  it("draws the tiles around one in its grid", async () => {
    const started = await start({ drawAhead: true });
    const { plugin } = await add(started, [ROADS, ICE], { grids: BOTH });
    const ice = { z: 2, x: 0, y: 1 };
    await Promise.all([
      started.client.getTile({ ...tile, grid: webMercatorQuad.id }),
      started.client.getTile({ layer: "ice", grid: nasaArctic.id, ...ice }),
    ]);
    const all = await drawn(plugin);
    const boxesOf = (name: string) =>
      all.filter(({ layer }) => layer === name).map(({ bbox }) => bbox);
    expect(boxesOf("roads")).toEqual(boxes(webMercatorQuad, place));
    expect(boxesOf("ice")).toEqual(boxes(nasaArctic, ice));
  });

  it("forgets the tiles of a level that is left", async () => {
    const started = await start({ drawAhead: true });
    const { plugin } = await add(started, [ROADS]);
    await Promise.all([
      started.client.getTile(tile),
      started.client.getTile({ ...tile, z: 6, x: 32, y: 20 }),
    ]);
    expect(await drawn(plugin)).toHaveLength(10);
  });

  it("draws nothing around a tile that is refused", async () => {
    const started = await start({ drawAhead: true });
    const { plugin } = await add(started, [ROADS, ICE], { grids: [webMercatorQuad] });
    await add(started, [{ ...ICE, name: "snow" }], { grids: [nasaArctic] });
    const wrong = { layer: "snow", grid: webMercatorQuad.id, ...place };
    await expect(started.client.getTile(wrong)).rejects.toMatchObject({ code: "InvalidCRS" });
    expect(await drawn(plugin)).toEqual([]);
  });
});
