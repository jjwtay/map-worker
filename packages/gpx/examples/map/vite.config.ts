import { demoConfig } from "../../../../examples/shared/vite.ts";

export default demoConfig({
  root: import.meta.dirname,
  modules: { VITE_GPX_PLUGIN: { source: "worker/plugin.ts", built: "gpx-plugin" } },
  dependencies: [
    "@gpx-ts/extensions",
    "@gpx-ts/extensions/topografix-style",
    "@gpx-ts/parser",
    "@gpx-ts/stats",
    "@map-worker/gpx > @xmlez/adapter-sax",
  ],
});
