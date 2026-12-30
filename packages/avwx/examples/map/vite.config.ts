import { demoConfig } from "../../../../examples/shared/vite.ts";

import { weatherProxy } from "./weather-proxy.ts";

/** A public one, which is not ours. The built demo is static files, which cannot have their own. */
const PUBLIC_PROXY = "https://proxy.cors.dev/?url={url}";

export default demoConfig({
  root: import.meta.dirname,
  modules: { VITE_AVWX_PLUGIN: { source: "worker/plugin.ts", built: "avwx-plugin" } },
  variables: { VITE_AVWX_PROXY: { serve: "/proxy?url={url}", build: PUBLIC_PROXY } },
  dependencies: [
    "@avwx-ts/awc-parser/gairmet",
    "@avwx-ts/awc-parser/metar",
    "@avwx-ts/awc-parser/pirep",
    "@avwx-ts/awc-parser/sigmet",
    "@avwx-ts/awc-parser/station",
    "@avwx-ts/geojson/awc",
    "@avwx-ts/request",
    "@avwx-ts/symbols",
    "@map-worker/avwx > @xmlez/adapter-sax",
  ],
  plugins: [weatherProxy()],
});
