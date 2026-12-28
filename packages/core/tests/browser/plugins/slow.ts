import { type PluginFactory, yieldToMessages } from "@map-worker/core/plugin";

import type { SlowContract } from "./slow-contract.js";

/** Takes its time for each image, and yields. The square with the number 13 always fails. */
const slow: PluginFactory<SlowContract> = (host, { milliseconds }) => ({
  layers: () => [{ name: "slow", crs: ["EPSG:3857"] }],
  async render({ width, height, bbox, isAhead }, signal) {
    const square = bbox[0] / 100;
    host.send({ type: "begin", square, ...(isAhead !== undefined && { isAhead }) });
    if (square === 13) throw new Error("bad luck");
    for (const start = performance.now(); performance.now() - start < milliseconds;) {
      await yieldToMessages();
      if (signal.aborted) {
        host.send({ type: "stopped", square });
        signal.throwIfAborted();
      }
    }
    host.send({ type: "end", square });
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d");
    return canvas;
  },
  onMessage: ({ type }) => {
    if (type === "slow:again") host.invalidate({ layer: "slow" });
  },
});

export default slow;
