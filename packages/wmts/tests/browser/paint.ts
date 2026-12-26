import type { PluginFactory, RenderRequest } from "@map-worker/core/plugin";

import type { PaintContract } from "./paint-contract.js";

/** Paints each image red, and remembers what it was asked for. */
const paint: PluginFactory<PaintContract> = (host, options) => {
  let layers = options;
  const seen: RenderRequest[] = [];
  return {
    layers: () => layers,
    async render(request) {
      seen.push(request);
      if (request.layer === "slow") await new Promise(() => {});
      const canvas = new OffscreenCanvas(request.width, request.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("no context");
      context.fillStyle = "#f00";
      context.fillRect(0, 0, request.width, request.height);
      return canvas;
    },
    infoFormats: ["application/x-seen", "text/html"],
    featureInfo: (request) =>
      request.infoFormat === "text/html"
        ? `<b>${request.layer}</b>`
        : { id: request.layer, request },
    onRequest(message) {
      if (message.type === "paint:layers") {
        layers = message.layers;
        host.layersChanged();
      }
      return seen;
    },
  };
};

export default paint;
