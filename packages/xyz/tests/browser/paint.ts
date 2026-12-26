import type { PluginFactory, RenderRequest } from "@map-worker/core/plugin";

import type { PaintContract } from "./paint-contract.js";

/** Paints the left half of each image red, and remembers what it was asked for. */
const paint: PluginFactory<PaintContract> = (host, options) => {
  let layers = options;
  const seen: RenderRequest[] = [];
  return {
    layers: () =>
      Object.entries(layers).map(([name, crs]) => ({ name, crs, styles: [{ name: "night" }] })),
    async render(request) {
      seen.push(request);
      if (request.layer === "slow") await new Promise(() => {});
      const { width, height } = request;
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("no context");
      context.fillStyle = "#f00";
      context.fillRect(0, 0, width / 2, height);
      return canvas;
    },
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
