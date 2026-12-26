import { MapWorker, type PluginHandle } from "@map-worker/core";
import type { MapLayer } from "@map-worker/core/plugin";
import { onTestFinished } from "vitest";

import {
  type AddLayersOptions,
  wmts,
  type WmtsClient,
  type WmtsLayers,
  type WmtsOptions,
} from "../../src/index.js";
import type { PaintContract } from "./paint-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
export const url = new URL("./paint.ts", here).href;

export const ROADS: MapLayer = { name: "roads", crs: ["EPSG:3857"], queryable: true };
export const ICE: MapLayer = { name: "ice", crs: ["EPSG:3413"] };

export interface Started {
  readonly worker: MapWorker;
  readonly client: WmtsClient;
}

export interface Added {
  readonly plugin: PluginHandle<PaintContract>;
  readonly layers: WmtsLayers<PaintContract>;
}

/** A worker with WMTS that is closed when the test ends. */
export async function start(options?: WmtsOptions): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  return { worker, client: await worker.addProtocol(wmts(options)) };
}

/** Loads a plugin with these layers, and adds them to WMTS. */
export async function add(
  { worker, client }: Started,
  layers: readonly MapLayer[],
  options?: AddLayersOptions,
): Promise<Added> {
  const plugin = await worker.addPlugin<PaintContract>({ url, options: layers });
  return { plugin, layers: await client.addLayers(plugin, options) };
}

export const seen = (plugin: PluginHandle<PaintContract>) => plugin.request({ type: "paint:seen" });

export const tile = { layer: "roads", z: 5, x: 16, y: 10 } as const;
