import { fileURLToPath } from "node:url";

import { defaultClientConditions, defineConfig } from "vite";

import { weatherProxy } from "./weather-proxy.ts";

const file = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
/** The worker loads the plugin by its URL, so it is a file of its own, which no page imports. */
const PLUGIN = "avwx-plugin";
/** A public one, which is not ours. The built demo is static files, which cannot have their own. */
const PUBLIC_PROXY = "https://proxy.cors.dev/?url={url}";

/**
 * The demo with the weather. In development it runs on the sources of the packages. The build needs
 * `npm run build` before it: the servers of the protocols are files that are copied as they are.
 */
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  // The built demo can be in any folder of a site.
  base: "./",
  define: {
    "import.meta.env.VITE_AVWX_PLUGIN": JSON.stringify(
      command === "serve" ? "./worker/plugin.ts" : `./${PLUGIN}.js`,
    ),
    "import.meta.env.VITE_AVWX_PROXY": JSON.stringify(
      command === "serve" ? "/proxy?url={url}" : PUBLIC_PROXY,
    ),
  },
  resolve: {
    conditions: [
      ...(command === "serve" ? ["@map-worker/source"] : []),
      ...defaultClientConditions,
    ],
  },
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
  build: {
    target: "es2022",
    emptyOutDir: true,
    rolldownOptions: {
      input: { index: file("index.html"), [PLUGIN]: file("worker/plugin.ts") },
      // The worker needs the default export of the plugin.
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: ({ name }) => (name === PLUGIN ? "[name].js" : "assets/[name]-[hash].js"),
      },
    },
  },
}));
