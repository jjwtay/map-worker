import type { PluginHandle } from "@map-worker/core";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { LabelsResult } from "../../src/index.js";
import { add, addSquare, BLUE, type Client, map, pixel, pluginUrl, RED, start } from "./helpers.js";
import type { TextsContract } from "./plugins/texts-contract.js";

const addTexts = async (
  client: Client,
  options: Partial<TextsContract["options"]> = {},
): Promise<PluginHandle<TextsContract>> =>
  (
    await add<TextsContract>(client, {
      url: pluginUrl("texts"),
      options: { name: "towns", ...options },
    })
  ).plugin;

const seen = async (plugin: PluginHandle<TextsContract>) => plugin.request({ type: "texts:seen" });

describe("an image without texts", () => {
  it("is only drawn when it is asked for", async () => {
    const client = await start();
    const plugin = await addTexts(client);
    const colorWith = async (more: object): Promise<readonly number[]> =>
      pixel((await client.wms.getMap({ ...map("towns"), cache: false, ...more })).image);
    expect(await colorWith({})).toEqual(RED);
    expect(await colorWith({ labels: true })).toEqual(RED);
    expect(await colorWith({ labels: false })).toEqual(BLUE);
    const { drawn } = await seen(plugin);
    // A plugin that knows nothing of it sees what it has always seen.
    expect(drawn.map((request) => "labels" in request)).toEqual([false, false, true]);
  });

  it("is another one for the cache", async () => {
    const client = await start();
    const plugin = await addTexts(client);
    for (const labels of [undefined, false, true, false]) {
      const { image } = await client.wms.getMap({
        ...map("towns"),
        ...(labels !== undefined && { labels }),
      });
      expect(await pixel(image)).toEqual(labels === false ? BLUE : RED);
    }
    expect((await seen(plugin)).drawn).toHaveLength(2);
  });

  it("does not matter for what is at a pixel", async () => {
    const client = await start();
    await addTexts(client);
    const { answers } = await client.wms.getFeatureInfo({
      ...map("towns"),
      labels: false,
      infoFormat: "application/x-seen",
      i: 1,
      j: 1,
    });
    expect(answers[0]?.content).not.toHaveProperty("labels");
  });
});

describe("the texts of a map", () => {
  it("are those of its layers, the lowest first, with all that is needed to draw them", async () => {
    const client = await start();
    await addTexts(client);
    await addTexts(client, { name: "rivers" });
    const answer = await client.wms.getLabels(map("rivers", "towns"));
    expectTypeOf(answer).toEqualTypeOf<LabelsResult>();
    const { labels, failed } = answer;
    expect(failed).toEqual([]);
    expect(labels.map(({ layer, id, chosen }) => [layer, id, chosen])).toEqual([
      ["rivers", "bern", 1],
      ["rivers", "köniz", undefined],
      ["towns", "bern", 1],
      ["towns", "köniz", undefined],
    ]);
    expect(labels[0]).toEqual({
      layer: "rivers",
      id: "bern",
      text: "Bern",
      font: "600 11px Helvetica, Arial, sans-serif",
      lineHeight: 13,
      color: "#333333",
      halo: { color: "#ffffff", width: 3 },
      size: { width: 30, height: 16 },
      order: 0,
      spots: [
        { at: [7.4, 46.9], x: 20, y: 0 },
        { at: [7.4, 46.9], x: -20, y: 0 },
      ],
      chosen: 1,
    });
  });

  it("are asked for with the map, and without what only matters for its image", async () => {
    const client = await start();
    const plugin = await addTexts(client);
    await client.wms.getLabels({
      ...map("towns"),
      styles: ["day"],
      time: "2026-12-31T00:00:00Z",
      pixelRatio: 2,
      bgcolor: "#ffffff",
      format: "image/png",
      labels: false,
    });
    const { drawn, asked } = await seen(plugin);
    expect(drawn).toEqual([]);
    expect(asked).toEqual([
      {
        layer: "towns",
        style: "day",
        crs: "EPSG:3857",
        bbox: [0, 0, 100, 100],
        width: 10,
        height: 10,
        pixelRatio: 2,
        time: "2026-12-31T00:00:00Z",
      },
    ]);
  });

  it("are none for a layer without texts", async () => {
    const client = await start();
    await addSquare(client, { name: "squares", color: "#f00" });
    await addTexts(client, { behavior: "empty" });
    await addTexts(client, { name: "rivers", behavior: "none" });
    expect(await client.wms.getLabels(map("squares", "towns", "rivers"))).toEqual({
      labels: [],
      failed: [],
    });
  });

  it("have the errors of the map", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    await addTexts(client);
    await expect(client.wms.getLabels(map("roads"))).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
    await expect(client.wms.getLabels({ ...map("towns"), crs: "EPSG:4326" })).rejects.toMatchObject(
      { code: "InvalidCRS" },
    );
    await expect(client.wms.getLabels({ ...map("towns"), width: 0 })).rejects.toBeInstanceOf(
      RangeError,
    );
  });

  it.each([
    [{ behavior: "throw" }, "PluginFailed"],
    [{ behavior: "uncloneable" }, "PluginFailed"],
    [{ behavior: "hang" }, "Timeout"],
  ] as const)("follow onLayerError: %o", async (more, code) => {
    const error = { code, layer: "rivers" };
    const view = { ...map("rivers", "towns"), timeoutMs: 200 };
    const strict = await start();
    await addTexts(strict);
    await addTexts(strict, { name: "rivers", ...more });
    // When it takes too long, the page can be the first to say so, and does not know the layer.
    await expect(strict.wms.getLabels(view)).rejects.toMatchObject({ code });

    const lenient = await start({ onLayerError: "draw-rest" });
    await addTexts(lenient);
    await addTexts(lenient, { name: "rivers", ...more });
    const { labels, failed } = await lenient.wms.getLabels(view);
    expect(labels.map(({ layer }) => layer)).toEqual(["towns", "towns"]);
    expect(failed).toMatchObject([error]);
  });

  it("are aborted with the request", async () => {
    const client = await start();
    const plugin = await addTexts(client, { behavior: "hang" });
    const abort = new AbortController();
    const asking = client.wms.getLabels({ ...map("towns"), signal: abort.signal });
    await expect.poll(async () => (await seen(plugin)).asked.length).toBe(1);
    abort.abort(new Error("the map has moved"));
    await expect(asking).rejects.toThrow("the map has moved");
    await expect.poll(async () => (await seen(plugin)).aborted).toBe(1);
  });
});
