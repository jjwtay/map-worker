/** Starts the worker, with the KML plugin and the two protocols on it. */
import { MapWorker, type PluginHandle } from "@map-worker/core";
import { wfs, type WfsClient } from "@map-worker/wfs";
import { wms, type WmsClient } from "@map-worker/wms";

import type { KmlContract } from "../contract.js";

export interface KmlServer {
  /** What loads the files, and gives the rows of the tree. */
  readonly kml: PluginHandle<KmlContract>;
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
  const kml = await worker.addPlugin<KmlContract>({
    url: new URL(import.meta.env["VITE_KML_PLUGIN"], document.baseURI),
    options: proxy === undefined ? undefined : { proxy },
  });
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(kml);
  await features.addLayers(kml);
  return { kml, maps, features };
}
