import { fileURLToPath } from "node:url";

import { defaultClientConditions, defineConfig } from "vite";

import { devProxy } from "./dev-proxy.ts";

const file = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
/** The worker loads the plugin by its URL, so it is a file of its own, which no page imports. */
const PLUGIN = "kml-plugin";

/**
 * The demo with KML files. In development it runs on the sources of the packages. The build needs
 * `npm run build` before it: the servers of the protocols are files that are copied as they are.
 */
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  // The built demo can be in any folder of a site.
  base: "./",
  define: {
    "import.meta.env.VITE_KML_PLUGIN": JSON.stringify(
      command === "serve" ? "./worker/plugin.ts" : `./${PLUGIN}.js`,
    ),
  },
  resolve: {
    conditions: [
      ...(command === "serve" ? ["@map-worker/source"] : []),
      ...defaultClientConditions,
    ],
  },
  plugins: [devProxy()],
  server: { fs: { allow: ["../../../.."] } },
  // Vite finds these late, in the worker, and would then load the page again.
  optimizeDeps: {
    include: [
      "leaflet",
      "@mapez/leaflet-wc",
      "@kml-ts/geojson",
      "@kml-ts/parser",
      "@kml-ts/zip-adapter-fflate",
      "@xmlez/adapter-sax",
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
