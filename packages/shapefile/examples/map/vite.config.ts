import { demoConfig } from "../../../../examples/shared/vite.ts";

export default demoConfig({
  root: import.meta.dirname,
  modules: {
    VITE_SHAPEFILE_PLUGIN: { source: "worker/plugin.ts", built: "shapefile-plugin" },
    VITE_SHAPEFILE_FETCHER: { source: "worker/fetcher.ts", built: "shapefile-fetcher" },
    VITE_SHAPEFILE_PROJECTIONS: { source: "worker/projections.ts", built: "shapefile-projections" },
  },
  dependencies: [
    "@shapefile-ts/geojson",
    "@shapefile-ts/parser",
    "@shapefile-ts/zip-adapter-fflate",
    "@sld-ts/evaluate",
    "@sld-ts/parser",
    "@xmlez/adapter",
    "@map-worker/sld > @xmlez/adapter-sax",
    "@mapez/mapi-proj4",
  ],
});
