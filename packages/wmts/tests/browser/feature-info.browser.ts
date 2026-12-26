import { describe, expect, expectTypeOf, it } from "vitest";

import { add, ROADS, start, tile } from "./helpers.js";
import type { Seen } from "./paint-contract.js";

const html = { infoFormat: "text/html", i: 120, j: 80 } as const;

describe("getFeatureInfo", () => {
  it("asks what is at a pixel of a tile, with the types of the plugin", async () => {
    const started = await start();
    const { layers } = await add(started, [ROADS]);
    const answers = await layers.getFeatureInfo({
      ...tile,
      ...html,
      infoFormat: "application/x-seen",
    });
    expectTypeOf(answers[0]?.content).toEqualTypeOf<Seen | undefined>();
    expect(answers).toMatchObject([
      {
        layer: "roads",
        infoFormat: "application/x-seen",
        content: { request: { width: 256, height: 256, i: 120, j: 80, featureCount: 1 } },
      },
    ]);
    const never = () =>
      // @ts-expect-error -- The contract has no such format.
      layers.getFeatureInfo({ ...tile, ...html, infoFormat: "text/plain" });
    await expect(never()).rejects.toMatchObject({ code: "InvalidFormat" });
  });

  it("takes the pixel of the tile as the page shows it, whatever the pixelRatio", async () => {
    const started = await start();
    const { layers } = await add(started, [ROADS]);
    const options = { ...tile, ...html, infoFormat: "application/x-seen" } as const;
    const [answer] = await layers.getFeatureInfo({ ...options, i: 120.6, pixelRatio: 2 });
    expect(answer?.content.request).toMatchObject({ width: 512, pixelRatio: 2, i: 241, j: 160 });
    const [last] = await layers.getFeatureInfo({ ...options, i: 255.9, pixelRatio: 1.001 });
    expect(last?.content.request.i).toBeLessThan(last?.content.request.width ?? 0);
  });

  it("asks the layers of all plugins on the client, the topmost first", async () => {
    const started = await start();
    const roads = await add(started, [ROADS]);
    await add(started, [{ ...ROADS, name: "rails" }]);
    const { layer: _layer, ...place } = tile;
    const options = { ...place, ...html, layers: ["roads", "rails"] };
    const all = await started.client.getFeatureInfo(options);
    expectTypeOf(all[0]?.content).toEqualTypeOf<unknown>();
    expect(all.map(({ content }) => content)).toEqual(["<b>rails</b>", "<b>roads</b>"]);
    expect(
      await started.client.getFeatureInfo({ ...options, queryLayers: ["roads"] }),
    ).toHaveLength(1);
    const own = await roads.layers.getFeatureInfo(options);
    expect(own.map(({ layer }) => layer)).toEqual(["roads"]);
  });

  it.each([{ i: -1 }, { i: 256 }, { j: 256 }, { j: Number.NaN }])(
    "refuses a pixel that is not in the tile: %o",
    async (more) => {
      const started = await start();
      await add(started, [ROADS]);
      await expect(
        started.client.getFeatureInfo({ ...tile, ...html, ...more }),
      ).rejects.toMatchObject({ code: "InvalidPoint" });
    },
  );

  it.each([{ featureCount: 0 }, { queryLayers: [] }])("rejects %o", async (more) => {
    const started = await start();
    await add(started, [ROADS]);
    await expect(
      started.client.getFeatureInfo({ ...tile, ...html, ...more }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
