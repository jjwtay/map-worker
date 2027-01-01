import { MapWorker, type PluginContract, type PluginHandle } from "@map-worker/core";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

import {
  type GetViewOptions,
  view,
  type ViewCamera,
  type ViewClient,
  type ViewOptions,
  type ViewReceiver,
} from "../../src/index.js";
import { SCREEN } from "../../src/plugin.js";
import type { GlobeCamera, GlobeContract } from "./globe-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./globe.ts", here).href;

interface Started {
  readonly worker: MapWorker;
  readonly plugin: PluginHandle<GlobeContract>;
  readonly client: ViewClient<GlobeCamera>;
}

async function start(
  layers: GlobeContract["options"] = { sky: [SCREEN], half: [SCREEN], slow: [SCREEN] },
  options?: ViewOptions,
): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugin = await worker.addPlugin<GlobeContract>({ url, options: layers });
  const client = await worker.addProtocol(view<GlobeCamera>(options));
  await client.addLayers(plugin);
  return { worker, plugin, client };
}

const cameraOf = (color: string): GlobeCamera => ({ width: 40, height: 30, color });
const seen = (plugin: PluginHandle<GlobeContract>) => plugin.request({ type: "globe:seen" });

function pixel(image: ImageBitmap, x = 1): readonly number[] {
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(image, 0, 0);
  return [...context.getImageData(x, 1, 1, 1).data];
}

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

describe("getView", () => {
  it("draws the whole screen for the camera", async () => {
    const { plugin, client } = await start();
    const image = await client.getView({ layers: ["sky"], camera: cameraOf("#f00") });
    expectTypeOf(image).toEqualTypeOf<ImageBitmap>();
    expect([image.width, image.height]).toEqual([40, 30]);
    expect(pixel(image)).toEqual(RED);
    expect(await seen(plugin)).toEqual({
      cameras: [cameraOf("#f00")],
      requests: [
        { layer: "sky", crs: SCREEN, bbox: [0, 0, 40, 30], width: 40, height: 30, pixelRatio: 1 },
      ],
    });
  });

  it("has whole pixels for a screen with more of them", async () => {
    const { plugin, client } = await start();
    const camera = { ...cameraOf("#f00"), width: 33.3 };
    const image = await client.getView({ layers: ["sky"], camera, pixelRatio: 1.5 });
    expect([image.width, image.height]).toEqual([50, 45]);
    expect((await seen(plugin)).requests).toMatchObject([
      { bbox: [0, 0, 33.3, 30], width: 50, height: 45, pixelRatio: 1.5 },
    ]);
  });

  it("never takes an image from the cache, since that does not know the camera", async () => {
    const { plugin, client } = await start();
    const draw = async (color: string) =>
      pixel(await client.getView({ layers: ["sky"], camera: cameraOf(color) }));
    expect(await draw("#f00")).toEqual(RED);
    expect(await draw("#00f")).toEqual(BLUE);
    expect(await draw("#00f")).toEqual(BLUE);
    expect((await seen(plugin)).requests).toHaveLength(3);
  });

  it("gives each of two views at the same time its own camera", async () => {
    const { client } = await start();
    const images = await Promise.all(
      ["#f00", "#00f", "#f00"].map((color) =>
        client.getView({ layers: ["sky", "half"], camera: cameraOf(color) }),
      ),
    );
    expect(images.map((image) => pixel(image))).toEqual([RED, BLUE, RED]);
    expect(images.map((image) => pixel(image, 30))).toEqual([RED, BLUE, RED]);
  });

  it("passes on styles, times, the background, and that there are no texts", async () => {
    const { plugin, client } = await start();
    const image = await client.getView({
      layers: ["half"],
      styles: ["night"],
      time: "2026-12-26T00:00:00Z",
      bgcolor: "#0000ff",
      labels: false,
      camera: cameraOf("#f00"),
    });
    expect([pixel(image), pixel(image, 30)]).toEqual([RED, BLUE]);
    expect((await seen(plugin)).requests).toMatchObject([
      { style: "night", time: "2026-12-26T00:00:00Z", labels: false },
    ]);
  });

  it.each<Partial<GetViewOptions<GlobeCamera>>>([
    { layers: [] },
    { styles: ["night", "night"] },
    { pixelRatio: 0 },
    { bgcolor: "red" },
    { camera: { ...cameraOf("#f00"), width: 0 } },
    { camera: { ...cameraOf("#f00"), height: Number.NaN } },
  ])("rejects %o without asking the worker", async (more) => {
    const { plugin, client } = await start();
    const options = { layers: ["sky"], camera: cameraOf("#f00"), ...more };
    await expect(client.getView(options)).rejects.toBeInstanceOf(RangeError);
    expect(await seen(plugin)).toEqual({ cameras: [], requests: [] });
  });

  it("can be aborted, and has a time limit", async () => {
    const { client } = await start(undefined, { timeoutMs: 30 });
    const slow = { layers: ["slow"], camera: cameraOf("#f00") };
    await expect(client.getView(slow)).rejects.toMatchObject({ code: "Timeout" });
    const abort = new AbortController();
    const drawing = client.getView({ ...slow, timeoutMs: 10_000, signal: abort.signal });
    abort.abort(new Error("moved on"));
    await expect(drawing).rejects.toThrow("moved on");
  });

  it("sends nothing when it was aborted before", async () => {
    const { plugin, client } = await start();
    const signal = AbortSignal.abort(new Error("too late"));
    const options = { layers: ["sky"], camera: cameraOf("#f00"), signal };
    await expect(client.getView(options)).rejects.toThrow("too late");
    expect((await seen(plugin)).cameras).toEqual([]);
  });
});

describe("addLayers", () => {
  it("only sends the camera to the plugins that were added, until they are taken out", async () => {
    const { worker, plugin, client } = await start();
    const options = { stars: [SCREEN] };
    const other = await worker.addPlugin<GlobeContract>({ url, options });
    const camera = cameraOf("#f00");
    await client.getView({ layers: ["sky"], camera });
    expect((await seen(other)).cameras).toEqual([]);
    const layers = await client.addLayers(other);
    await client.getView({ layers: ["stars", "half"], camera });
    expect((await seen(other)).cameras).toEqual([camera]);
    await layers.remove();
    await client.getView({ layers: ["sky"], camera });
    expect((await seen(other)).cameras).toEqual([camera]);
    expect((await seen(plugin)).cameras).toHaveLength(3);
    await expect(client.getView({ layers: ["stars"], camera })).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
  });

  it("refuses a plugin that draws maps only, and goes on without it", async () => {
    const { worker, client } = await start();
    const map = await worker.addPlugin<GlobeContract>({ url, options: { roads: ["EPSG:3857"] } });
    const error = await client.addLayers(map).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code: "InvalidCRS" });
    expect(String(error)).toContain("EPSG:3857");
    expect(String(error)).toContain(SCREEN);
    await client.getView({ layers: ["sky"], camera: cameraOf("#f00") });
    expect((await seen(map)).cameras).toEqual([]);
  });

  it("goes on when a plugin was removed from the worker", async () => {
    const { worker, plugin, client } = await start();
    const onError = vi.fn();
    worker.on("error", onError);
    const other = await worker.addPlugin<GlobeContract>({ url, options: { stars: [SCREEN] } });
    await client.addLayers(other);
    await plugin.remove();
    const image = await client.getView({ layers: ["stars"], camera: cameraOf("#00f") });
    expect(pixel(image)).toEqual(BLUE);
    expect(onError).not.toHaveBeenCalled();
  });

  it("only takes plugins that know the message with this camera", () => {
    interface MapContract extends PluginContract {
      readonly messages: { readonly type: "map:other" };
    }
    type Wanted = ViewReceiver<GlobeCamera>;
    expectTypeOf<PluginHandle<GlobeContract>>().toExtend<Wanted>();
    expectTypeOf<PluginHandle<MapContract>>().not.toExtend<Wanted>();
    // The plugin needs a color, which this camera does not have.
    expectTypeOf<PluginHandle<GlobeContract>>().not.toExtend<ViewReceiver<ViewCamera>>();
  });
});

it("says when a layer has to be drawn again", async () => {
  const { plugin, client } = await start();
  const outdated = vi.fn();
  const stop = client.on("outdated", outdated);
  await plugin.request({ type: "globe:changed" });
  expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "sky" });
  stop();
  await plugin.request({ type: "globe:changed" });
  expect(outdated).toHaveBeenCalledOnce();
});
