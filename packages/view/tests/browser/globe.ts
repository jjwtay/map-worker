import type {
  LayerPlugin,
  MapLayer,
  PluginHost,
  PluginImage,
  PluginMessage,
  RenderRequest,
  RequestMessage,
} from "@map-worker/core/plugin";

import type { ViewMessage } from "../../src/plugin.js";
import type { GlobeCamera, GlobeContract } from "./globe-contract.js";

const isView = (message: PluginMessage): message is ViewMessage<GlobeCamera> =>
  message.type === "view";

/** Fills each image with the color of its camera, after a moment. */
export default class Globe implements LayerPlugin<GlobeContract> {
  readonly #host: PluginHost<GlobeContract>;
  readonly #options: GlobeContract["options"];
  readonly #cameras: GlobeCamera[] = [];
  readonly #requests: RenderRequest[] = [];

  constructor(host: PluginHost<GlobeContract>, options: GlobeContract["options"]) {
    this.#host = host;
    this.#options = options;
  }

  layers(): readonly MapLayer[] {
    return Object.entries(this.#options).map(([name, crs]) => ({
      name,
      crs,
      styles: [{ name: "night" }],
    }));
  }

  onMessage(message: PluginMessage): void {
    if (isView(message)) {
      this.#cameras.push(message.camera);
    }
  }

  async render(request: RenderRequest): Promise<PluginImage> {
    const camera = this.#cameras.at(-1);
    this.#requests.push(request);
    await new Promise((resolve) => {
      setTimeout(resolve, request.layer === "slow" ? 60_000 : 20);
    });
    const { width, height } = request;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context === null || camera === undefined) throw new Error("no context or camera");
    context.fillStyle = camera.color;
    // The second layer has only the left half.
    context.fillRect(0, 0, request.layer === "half" ? width / 2 : width, height);
    return canvas;
  }

  onRequest(message: RequestMessage<GlobeContract, "globe:seen" | "globe:changed">) {
    if (message.type === "globe:changed") {
      this.#host.invalidate({ layer: "sky" });
      return true;
    }
    return { cameras: this.#cameras, requests: this.#requests };
  }
}
