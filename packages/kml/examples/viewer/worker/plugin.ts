/** The KML plugin, which also says how long it takes to draw. Most applications only need its export. */
import type { PluginHost, PluginImage, RenderRequest } from "@map-worker/core/plugin";
import { KmlPlugin } from "@map-worker/kml/plugin";

import type { ViewerContract } from "../contract.js";

export default class ViewerPlugin extends KmlPlugin {
  readonly #host: PluginHost<ViewerContract>;

  constructor(host: PluginHost<ViewerContract>, options: ViewerContract["options"]) {
    super(host, options);
    this.#host = host;
  }

  override async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const start = performance.now();
    const image = await super.render(request, signal);
    this.#host.send({ type: "drawn", milliseconds: performance.now() - start });
    return image;
  }
}
