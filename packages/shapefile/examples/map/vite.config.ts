import { fileURLToPath } from "node:url";

import { defaultClientConditions, defineConfig } from "vite";

const file = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
/** The worker loads these by their URLs, so each is a file of its own, which no page imports. */
const MODULES = ["plugin", "fetcher", "projections"] as const;
const builtName = (name: string): string => `shapefile-${name}`;

/**
 * The demo with shapefiles. In development it runs on the sources of the packages. The build needs
 * `npm run build` before it: the servers of the protocols are files that are copied as they are.
 */
export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  // The built demo can be in any folder of a site.
  base: "./",
  define: Object.fromEntries(
    MODULES.map((name) => [
      `import.meta.env.VITE_SHAPEFILE_${name.toUpperCase()}`,
      JSON.stringify(command === "serve" ? `./worker/${name}.ts` : `./${builtName(name)}.js`),
    ]),
  ),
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
      "@shapefile-ts/geojson",
      "@shapefile-ts/parser",
      "@shapefile-ts/zip-adapter-fflate",
      "@sld-ts/evaluate",
      "@sld-ts/parser",
      "@xmlez/adapter",
      "@map-worker/sld > @xmlez/adapter-sax",
      "@mapez/mapi-proj4",
    ],
  },
  worker: { format: "es" },
  build: {
    target: "es2022",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        index: file("index.html"),
        ...Object.fromEntries(MODULES.map((name) => [builtName(name), file(`worker/${name}.ts`)])),
      },
      // The worker needs the default exports.
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: ({ name }) =>
          MODULES.some((one) => builtName(one) === name) ? "[name].js" : "assets/[name]-[hash].js",
      },
    },
  },
}));
