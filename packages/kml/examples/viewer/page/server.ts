/** Starts the worker, with the KML plugin and the two protocols on it. */
import { MapWorker, type PluginHandle } from "@map-worker/core";
import { wfs, type WfsClient } from "@map-worker/wfs";
import { wms, type WmsClient } from "@map-worker/wms";

import { kml } from "@map-worker/kml";

import type { ViewerContract } from "../contract.js";

export interface KmlServer {
  /** What loads the files, and says what is in them. */
  readonly kml: PluginHandle<ViewerContract>;
  /** What gives the images, and what is at a pixel. */
  readonly maps: WmsClient;
  /** What gives a placemark with all that is known of it. */
  readonly features: WfsClient;
}

export async function startServer(
  proxy: string | undefined,
  onError: (error: unknown) => void,
): Promise<KmlServer> {
  const worker = new MapWorker();
  worker.on("error", onError);
  const url = new URL(import.meta.env["VITE_KML_PLUGIN"], document.baseURI);
  const files = (await worker.use(
    kml({ url, ...(proxy !== undefined && { proxy }) }),
    // The plugin of this demo sends one event more.
  )) as unknown as PluginHandle<ViewerContract>;
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(files);
  await features.addLayers(files);
  return { kml: files, maps, features };
}
