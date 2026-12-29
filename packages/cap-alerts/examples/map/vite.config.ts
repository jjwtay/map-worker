import { fileURLToPath } from "node:url";

import { defaultClientConditions, defineConfig } from "vite";

const file = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
/** The worker loads these by their URLs, so they are files of their own, which no page imports. */
const PLUGIN = "cap-alerts-plugin";
const EXAMPLES = "examples";

/**
 * The demo with alerts. In development it runs on the sources of the packages. The build needs
 * `npm run build` before it: the servers of the protocols are files that are copied as they are.
 */
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  // The built demo can be in any folder of a site.
  base: "./",
  define: {
    "import.meta.env.VITE_ALERTS_PLUGIN": JSON.stringify(
      command === "serve" ? "./worker/plugin.ts" : `./${PLUGIN}.js`,
    ),
    "import.meta.env.VITE_ALERTS_EXAMPLES": JSON.stringify(
      command === "serve" ? "./worker/examples.ts" : `./${EXAMPLES}.js`,
    ),
  },
  resolve: {
    conditions: [
      ...(command === "serve" ? ["@map-worker/source"] : []),
      ...defaultClientConditions,
    ],
  },
  server: { fs: { allow: ["../../../.."] } },
  // Vite finds these late, in the worker, and would then load the page again.
  optimizeDeps: {
    include: [
      "leaflet",
      "@mapez/leaflet-wc",
      "@cap-alerts-ts/feed",
      "@cap-alerts-ts/geojson",
      "@cap-alerts-ts/lifecycle",
      "@cap-alerts-ts/parser",
      "@cap-alerts-ts/symbols",
      "@map-worker/cap-alerts > @xmlez/adapter-sax",
    ],
  },
  worker: { format: "es" },
  build: {
    target: "es2022",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        index: file("index.html"),
        [PLUGIN]: file("worker/plugin.ts"),
        [EXAMPLES]: file("worker/examples.ts"),
      },
      // The worker needs the default exports of its files.
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: ({ name }) =>
          name === PLUGIN || name === EXAMPLES ? "[name].js" : "assets/[name]-[hash].js",
      },
    },
  },
}));
