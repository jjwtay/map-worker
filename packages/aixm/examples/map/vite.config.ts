import { demoConfig } from "../../../../examples/shared/vite.ts";

export default demoConfig({
  root: import.meta.dirname,
  modules: { VITE_AIXM_PLUGIN: { source: "worker/plugin.ts", built: "aixm-plugin" } },
  dependencies: [
    "@aixm-ts/geojson",
    "@aixm-ts/parser",
    "@aixm-ts/parser/features",
    "@aixm-ts/symbols",
    "@map-worker/aixm > @xmlez/adapter-sax",
  ],
});
