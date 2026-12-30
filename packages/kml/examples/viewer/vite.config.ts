import { demoConfig } from "../../../../examples/shared/vite.ts";

import { devProxy } from "./dev-proxy.ts";

export default demoConfig({
  root: import.meta.dirname,
  modules: { VITE_KML_PLUGIN: { source: "worker/plugin.ts", built: "kml-plugin" } },
  dependencies: [
    "@kml-ts/geojson",
    "@kml-ts/parser",
    "@kml-ts/zip-adapter-fflate",
    "@xmlez/adapter-sax",
  ],
  plugins: [devProxy()],
});
