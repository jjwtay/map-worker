import type { PluginFactory } from "@map-worker/core/plugin";

import type { PaintContract } from "./paint-contract.js";

/** Paints its layers red, and counts how often. */
const paint: PluginFactory<PaintContract> = (host, options) => {
  let { names } = options;
  let drawn = 0;
  return {
    layers: () => names.map((name) => ({ name, crs: ["EPSG:3857"], queryable: true })),
    render({ width, height }) {
      drawn += 1;
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("no context");
      context.fillStyle = "#f00";
      context.fillRect(0, 0, width, height);
      return canvas;
    },
    infoFormats: ["text/plain"],
    featureInfo: ({ layer, i, j, featureCount }) => `${layer} ${i} ${j} ${featureCount}`,
    onMessage(message) {
      for (const layer of message.type === "paint:again" ? names : []) host.invalidate({ layer });
    },
    onRequest(message) {
      if (message.type === "paint:names") {
        names = message.names;
        host.layersChanged();
      }
      return drawn;
    },
  };
};

export default paint;
