import { defaultClientConditions, defineConfig } from "vite";

import { weatherProxy } from "./weather-proxy.ts";

/** The demo with the weather. It is only for development, and runs on the sources of the packages. */
export default defineConfig({
  root: import.meta.dirname,
  resolve: { conditions: ["@map-worker/source", ...defaultClientConditions] },
  plugins: [weatherProxy()],
  server: { fs: { allow: ["../../../.."] } },
  // Vite finds these late, in the worker, and would then load the page again.
  optimizeDeps: {
    include: [
      "leaflet",
      "@mapez/leaflet-wc",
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
  },
  worker: { format: "es" },
});
