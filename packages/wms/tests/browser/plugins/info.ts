import type { PluginFactory } from "@map-worker/core/plugin";
import type { InfoContract } from "./info-contract.js";

/** Draws nothing, and answers what is at a pixel with what it was asked. */
const info: PluginFactory<InfoContract> = (_host, options) => {
  const { name, queryable, behavior = "answer", mute = false, child, more } = options;
  const { formats = ["application/x-seen", "text/html"] } = options;
  let asked = 0;
  let aborted = 0;
  return {
    layers: () => [
      {
        ...more,
        name,
        crs: ["EPSG:3857"],
        ...(queryable !== undefined && { queryable }),
        ...(child !== undefined && { layers: [{ name: child }] }),
        styles: [{ name: "day", title: "Day" }],
      },
    ],
    render: ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d");
      return canvas;
    },
    infoFormats: formats,
    ...(!mute && {
      async featureInfo(request, signal) {
        asked += 1;
        signal.addEventListener("abort", () => (aborted += 1));
        if (behavior === "throw") throw new Error("no idea");
        if (behavior === "hang") await new Promise(() => {});
        if (behavior === "nothing") return undefined;
        if (behavior === "uncloneable") return { id: name, request, run: () => 1 };
        return request.infoFormat === "text/html" ? `<b>${name}</b>` : { id: name, request };
      },
    }),
    onRequest: () => ({ asked, aborted }),
  };
};

export default info;
