import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { fakeFiles } from "./packages/features/tests/fake-files.ts";
import { fakeShapefiles } from "./packages/shapefile/tests/fake-shapefiles.ts";
import { fakeWms } from "./packages/wms/tests/fake-wms.ts";
import { fakeWmts } from "./packages/wmts/tests/fake-wmts.ts";

/** The tests that need a real browser: `npm run test:browser`. */
export default defineConfig({
  plugins: [fakeFiles(), fakeShapefiles(), fakeWms(), fakeWmts()],
  optimizeDeps: {
    // The plugins of the examples import these in a worker, where Vite finds them too late: it
    // would then reload the page in the middle of a test.
    include: [
      "@aixm-ts/geojson",
      "@aixm-ts/parser",
      "@aixm-ts/parser/features",
      "@aixm-ts/symbols",
      "@avwx-ts/awc-parser/gairmet",
      "@avwx-ts/awc-parser/metar",
      "@avwx-ts/awc-parser/pirep",
      "@avwx-ts/awc-parser/sigmet",
      "@avwx-ts/awc-parser/station",
      "@avwx-ts/geojson/awc",
      "@avwx-ts/request",
      "@avwx-ts/symbols",
      "@cap-alerts-ts/feed",
      "@cap-alerts-ts/geojson",
      "@cap-alerts-ts/lifecycle",
      "@cap-alerts-ts/parser",
      "@cap-alerts-ts/symbols",
      "@gpx-ts/extensions",
      "@gpx-ts/extensions/topografix-style",
      "@gpx-ts/parser",
      "@gpx-ts/stats",
      "@kml-ts/geojson",
      "@kml-ts/parser",
      "@kml-ts/zip-adapter-fflate",
      "@map-worker/toolkit > @mapez/geometry",
      "@mapez/mapi-proj4",
      "@shapefile-ts/geojson",
      "@shapefile-ts/parser",
      "@shapefile-ts/zip-adapter-fflate",
      "@sld-ts/evaluate",
      "@sld-ts/parser",
      "@wms-ts/parser",
      "@wms-ts/request",
      "@wmts-ts/grid",
      "@wmts-ts/parser",
      "@wmts-ts/request",
      "@xmlez/adapter",
      "@xmlez/adapter-domparser",
      "@xmlez/adapter-sax",
      // It has a newer one than the examples.
      "@map-worker/aixm > @xmlez/adapter-sax",
      "@map-worker/avwx > @xmlez/adapter-sax",
      "@map-worker/cap-alerts > @xmlez/adapter-sax",
      "@map-worker/gpx > @xmlez/adapter-sax",
      "@map-worker/sld > @xmlez/adapter-sax",
    ],
  },
  resolve: {
    // As in vitest.config.ts: workspace packages are read from their sources.
    conditions: ["@map-worker/source"],
  },
  test: {
    include: ["packages/*/tests/**/*.browser.ts"],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      instances: [{ browser: "chromium" }, { browser: "firefox" }, { browser: "webkit" }],
    },
  },
});
