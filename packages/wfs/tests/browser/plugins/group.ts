import type { PluginFactory } from "@map-worker/core/plugin";

/** Layers inside of one that has no features itself. A request gives it another layer. */
const group: PluginFactory = (host) => {
  let names = ["inner"];
  return {
    layers: () => [
      {
        name: "outer",
        crs: ["EPSG:3857"],
        layers: names.map((name) => ({ name, title: `The ${name}`, bounds: [1, 2, 3, 4] })),
      },
    ],
    render: ({ width, height }) => new OffscreenCanvas(width, height),
    onRequest() {
      names = ["inner", "second"];
      host.layersChanged();
    },
    features: {
      describe: (layer) =>
        names.includes(layer) ? { fields: [], geometryType: "Point", filters: ["="] } : undefined,
      query: async (_, signal) => {
        await new Promise((resolve) => signal.addEventListener("abort", resolve));
        throw new Error("stopped");
      },
      count: async () => 0,
    },
  };
};

export default group;
