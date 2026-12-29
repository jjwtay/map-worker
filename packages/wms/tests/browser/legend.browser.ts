import type { PluginHandle } from "@map-worker/core";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { LegendEntries, LegendImage } from "../../src/index.js";
import {
  add,
  addSquare,
  BLUE,
  CLEAR,
  type Client,
  pixel,
  pluginUrl,
  RED,
  start,
  WHITE,
} from "./helpers.js";
import type { LegendContract } from "./plugins/legend-contract.js";

const addLegend = async (
  client: Client,
  options: Partial<LegendContract["options"]> = {},
): Promise<PluginHandle<LegendContract>> =>
  (
    await add<LegendContract>(client, {
      url: pluginUrl("legend"),
      options: { name: "towns", ...options },
    })
  ).plugin;

const entriesOf = { layer: "towns", output: "entries" } as const;

/** How many pixels of an image in some columns are neither clear nor of a color. */
async function inked(image: ImageBitmap, from: number, to: number, height: number) {
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  context?.drawImage(image, 0, 0);
  const data = context?.getImageData(from, 0, to - from, height).data ?? [];
  return data.filter((value, index) => index % 4 === 3 && value > 0).length;
}

describe("the entries of a legend", () => {
  it("are those of the plugin, with their titles and images", async () => {
    const client = await start();
    await addLegend(client);
    const answer = await client.wms.getLegendGraphic(entriesOf);
    expectTypeOf(answer).toEqualTypeOf<LegendEntries>();
    const { entries } = answer;
    expect(entries.map(({ title }) => title)).toEqual(["Large towns", undefined]);
    expect(entries.map(({ image }) => [image.width, image.height])).toEqual([
      [20, 20],
      [40, 20],
    ]);
    const colors = await Promise.all(entries.map(async ({ image }) => pixel(image)));
    expect(colors).toEqual([RED, BLUE]);
    // The plugin has kept its images.
    const again = await client.wms.getLegendGraphic(entriesOf);
    expect(await pixel(again.entries[0]?.image ?? new Blob())).toEqual(RED);
  });

  it("are asked for with the style, the scale and the size", async () => {
    const client = await start();
    const plugin = await addLegend(client);
    const seen = async (more: object) => {
      await client.wms.getLegendGraphic({ ...entriesOf, ...more });
      return (await plugin.request({ type: "legend:seen" })).request;
    };
    const usual = { layer: "towns", width: 20, height: 20, pixelRatio: 1 };
    expect(await seen({})).toEqual(usual);
    expect(await seen({ pixelRatio: 1.5 })).toEqual({
      ...usual,
      width: 30,
      height: 30,
      pixelRatio: 1.5,
    });
    expect(await seen({ style: "day", scale: 25_000, width: 32, height: 16 })).toEqual({
      ...usual,
      style: "day",
      scaleDenominator: 25_000,
      width: 32,
      height: 16,
    });
  });

  it("are none for a layer without a legend", async () => {
    const client = await start();
    await addSquare(client, { name: "squares", color: "#f00" });
    await addLegend(client, { behavior: "empty" });
    for (const layer of ["squares", "towns"]) {
      expect(await client.wms.getLegendGraphic({ ...entriesOf, layer })).toEqual({ entries: [] });
    }
  });
});

describe("the image of a legend", () => {
  it("has the symbols below each other, and the titles beside them", async () => {
    const client = await start();
    await addLegend(client);
    const answer = await client.wms.getLegendGraphic({ layer: "towns" });
    expectTypeOf(answer).toEqualTypeOf<LegendImage>();
    const { image } = answer;
    expect(image).toBeInstanceOf(ImageBitmap);
    expect(image.height).toBeGreaterThan(40);
    expect(image.width).toBeGreaterThan(60);
    expect(await pixel(image, 5, 5)).toEqual(RED);
    expect(await pixel(image, 35, image.height - 3)).toEqual(BLUE);
    expect(await pixel(image, image.width - 1, image.height - 1)).toEqual(CLEAR);
    // The title is right of the widest symbol, and there is none for the second one.
    expect(await inked(image, 42, image.width, 20)).toBeGreaterThan(20);
  });

  it("has a background, a color of the text and a format when they are asked for", async () => {
    const client = await start();
    await addLegend(client);
    const options = { layer: "towns", bgcolor: "#ffffff", color: "#0000ff" } as const;
    const answer = await client.wms.getLegendGraphic({ ...options, format: "image/png" });
    expectTypeOf(answer).toEqualTypeOf<LegendImage<Blob>>();
    expect(answer.image).toBeInstanceOf(Blob);
    expect(answer.image.type).toBe("image/png");
    const bitmap = await createImageBitmap(answer.image);
    expect(await pixel(bitmap, bitmap.width - 1, bitmap.height - 1)).toEqual(WHITE);
    const context = new OffscreenCanvas(bitmap.width, 20).getContext("2d");
    context?.drawImage(bitmap, 0, 0);
    const data = context?.getImageData(42, 0, bitmap.width - 42, 20).data ?? [];
    // All of the text is between white and blue.
    expect(data.filter((value, index) => index % 4 === 2 && value < 250)).toHaveLength(0);
    expect(data.filter((value, index) => index % 4 === 0 && value < 100).length).toBeGreaterThan(5);
    await expect(
      client.wms.getLegendGraphic({ ...options, format: "image/nonsense" }),
    ).rejects.toMatchObject({ code: "InvalidFormat" });
  });

  it("is larger with a pixelRatio", async () => {
    const client = await start();
    await addLegend(client);
    const one = await client.wms.getLegendGraphic({ layer: "towns" });
    const other = await start();
    await addLegend(other);
    const two = await other.wms.getLegendGraphic({ layer: "towns", pixelRatio: 2 });
    expect(two.image.height).toBe(one.image.height * 2);
    expect(Math.abs(two.image.width - one.image.width * 2)).toBeLessThan(6);
  });

  it("is an error for a layer without a legend", async () => {
    const client = await start();
    await addSquare(client, { name: "squares", color: "#f00" });
    await expect(client.wms.getLegendGraphic({ layer: "squares" })).rejects.toMatchObject({
      code: "OperationNotSupported",
      layer: "squares",
    });
  });
});

describe("a legend that cannot be given", () => {
  it("says what is wrong with the layer, the style or the plugin", async () => {
    const client = await start();
    await addLegend(client);
    await addLegend(client, { name: "broken", behavior: "throw" });
    await addLegend(client, { name: "odd", behavior: "nonsense" });
    await client.worker.addPlugin<LegendContract>({
      url: pluginUrl("legend"),
      options: { name: "elsewhere" },
    });
    const ask = async (more: object) => client.wms.getLegendGraphic({ ...entriesOf, ...more });
    for (const layer of ["nowhere", "elsewhere"]) {
      await expect(ask({ layer })).rejects.toMatchObject({ code: "LayerNotDefined", layer });
    }
    await expect(ask({ style: "night" })).rejects.toMatchObject({ code: "StyleNotDefined" });
    await expect(ask({ layer: "broken" })).rejects.toMatchObject({
      code: "PluginFailed",
      layer: "broken",
      message: expect.stringContaining("no idea"),
    });
    await expect(ask({ layer: "odd" })).rejects.toMatchObject({
      code: "PluginFailed",
      layer: "odd",
    });
  });

  it("refuses options that cannot be right", async () => {
    const client = await start();
    await addLegend(client);
    for (const wrong of [{ width: 0 }, { height: 1.5 }, { scale: 0 }, { pixelRatio: -1 }]) {
      await expect(client.wms.getLegendGraphic({ layer: "towns", ...wrong })).rejects.toThrow(
        RangeError,
      );
    }
    await expect(client.wms.getLegendGraphic({ layer: "towns", color: "red" })).rejects.toThrow(
      "color",
    );
  });

  it("stops waiting after its time, or when it is aborted, and tells the plugin", async () => {
    const client = await start();
    const plugin = await addLegend(client, { behavior: "hang" });
    await expect(
      client.wms.getLegendGraphic({ ...entriesOf, timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: "Timeout" });
    const abort = new AbortController();
    const asking = client.wms.getLegendGraphic({ ...entriesOf, signal: abort.signal });
    abort.abort(new Error("Never mind"));
    await expect(asking).rejects.toThrow("Never mind");
    await expect
      .poll(async () => (await plugin.request({ type: "legend:seen" })).aborted)
      .toBeGreaterThan(0);
  });
});
