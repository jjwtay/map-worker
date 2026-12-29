import type { LegendEntry, LegendRequest, PluginFactory } from "@map-worker/core/plugin";
import type { LegendContract } from "./legend-contract.js";

function symbol(color: string, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
  }
  return canvas;
}

/** Draws nothing, and has a legend. */
const legend: PluginFactory<LegendContract> = (_host, { name, behavior = "answer" }) => {
  let request: LegendRequest | undefined;
  let aborted = 0;
  let entries: readonly LegendEntry[] = [];
  return {
    layers: () => [
      { name, title: "Towns", crs: ["EPSG:3857"], styles: [{ name: "day", title: "Day" }] },
    ],
    render: ({ width, height }) => symbol("#fff", width, height),
    ...(behavior !== "none" && {
      async legend(asked, signal) {
        request = asked;
        signal.addEventListener("abort", () => (aborted += 1));
        if (behavior === "throw") throw new Error("no idea");
        if (behavior === "hang") await new Promise(() => {});
        if (behavior === "empty") return [];
        if (behavior === "nonsense") return [{ image: "red" as unknown as OffscreenCanvas }];
        const { width, height } = asked;
        // It gives the same ones again, so they have to stay its own.
        if (entries.length === 0) {
          entries = [
            { title: "Large towns", image: symbol("#f00", width, height) },
            { image: symbol("#00f", width * 2, height) },
          ];
        }
        return entries;
      },
    }),
    onRequest: () => ({ ...(request !== undefined && { request }), aborted }),
  };
};

export default legend;
