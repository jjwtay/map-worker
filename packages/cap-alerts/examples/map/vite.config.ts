import { demoConfig } from "../../../../examples/shared/vite.ts";

export default demoConfig({
  root: import.meta.dirname,
  modules: {
    VITE_ALERTS_PLUGIN: { source: "worker/plugin.ts", built: "cap-alerts-plugin" },
    VITE_ALERTS_EXAMPLES: { source: "worker/examples.ts", built: "examples" },
  },
  dependencies: [
    "@cap-alerts-ts/feed",
    "@cap-alerts-ts/geojson",
    "@cap-alerts-ts/lifecycle",
    "@cap-alerts-ts/parser",
    "@cap-alerts-ts/symbols",
    "@map-worker/cap-alerts > @xmlez/adapter-sax",
  ],
});
