import { MapWorker, type MapWorkerOptions, type PluginHandle } from "@map-worker/core";
import type { AnyContract, PluginContract } from "@map-worker/core/plugin";
import { onTestFinished } from "vitest";

import {
  type GetMapOptions,
  wms,
  type WmsClient,
  type WmsLayers,
  type WmsOptions,
} from "../../src/index.js";
import type { SquareContract } from "./plugins/square-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;

export const pluginUrl = (name: string): string => new URL(`./plugins/${name}.ts`, here).href;

/** A worker with WMS. */
export interface Client {
  readonly worker: MapWorker;
  readonly wms: WmsClient;
}

/** A worker with WMS that is closed when the test ends. */
export async function start(
  options: MapWorkerOptions & WmsOptions = {},
  onError: (error: unknown) => void = () => {},
): Promise<Client> {
  const worker = new MapWorker(options);
  onTestFinished(() => worker.close());
  worker.on("error", onError);
  return { worker, wms: await worker.addProtocol(wms(options)) };
}

/** Loads a plugin, and offers its layers in WMS. */
export async function add<C extends PluginContract = AnyContract>(
  client: Client,
  source: { readonly url: string; readonly options?: C["options"] },
): Promise<{ readonly plugin: PluginHandle<C>; readonly layers: WmsLayers<C> }> {
  const plugin = await client.worker.addPlugin<C>(source);
  return { plugin, layers: await client.wms.addLayers(plugin) };
}

export const addSquare = async (
  client: Client,
  options: SquareContract["options"],
): Promise<PluginHandle<SquareContract>> =>
  (await add<SquareContract>(client, { url: pluginUrl("square"), options })).plugin;

export const map = (...layers: string[]): GetMapOptions & { readonly format?: never } => ({
  layers,
  crs: "EPSG:3857",
  bbox: [0, 0, 100, 100],
  width: 10,
  height: 10,
});

/** The color of a pixel, as red, green, blue and alpha. */
export async function pixel(image: ImageBitmap | Blob, x = 1, y = 1): Promise<readonly number[]> {
  const bitmap = image instanceof Blob ? await createImageBitmap(image) : image;
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(bitmap, 0, 0);
  return [...context.getImageData(x, y, 1, 1).data];
}

export const RED = [255, 0, 0, 255];
export const BLUE = [0, 0, 255, 255];
export const WHITE = [255, 255, 255, 255];
export const CLEAR = [0, 0, 0, 0];
