/** How all demos are served in development, and built. */
import { join } from "node:path";

import {
  defaultClientConditions,
  defineConfig,
  type PluginOption,
  type UserConfigFnObject,
} from "vite";

/** A module that the worker loads by its URL, so it is a file of its own, which no page imports. */
interface WorkerModule {
  /** The file in the folder of the demo. */
  readonly source: string;
  /** Its name in the built demo, without `.js`. */
  readonly built: string;
}

export interface DemoOptions {
  /** The folder of the demo. */
  readonly root: string;
  /** The modules for the worker. The page finds the URL of each in `import.meta.env`, by its name. */
  readonly modules: Readonly<Record<string, WorkerModule>>;
  /** Other values in `import.meta.env`, by their names: in development, and built. */
  readonly variables?: Readonly<Record<string, { readonly serve: string; readonly build: string }>>;
  /** What only the worker imports. Vite finds that late, and would then load the page again. */
  readonly dependencies: readonly string[];
  readonly plugins?: readonly PluginOption[];
}

/**
 * The settings for a demo. In development it runs on the sources of the packages. The build needs
 * `npm run build` before it: the servers of the protocols are files that are copied as they are.
 */
export function demoConfig({
  root,
  modules,
  variables = {},
  dependencies,
  plugins = [],
}: DemoOptions): UserConfigFnObject {
  const files = Object.values(modules);
  const values = Object.entries({
    ...Object.fromEntries(
      Object.entries(modules).map(([name, { source, built }]) => [
        name,
        { serve: `./${source}`, build: `./${built}.js` },
      ]),
    ),
    ...variables,
  });
  return defineConfig(({ command }) => ({
    root,
    // The built demo can be in any folder of a site.
    base: "./",
    define: Object.fromEntries(
      values.map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value[command])]),
    ),
    resolve: {
      conditions: [
        ...(command === "serve" ? ["@map-worker/source"] : []),
        ...defaultClientConditions,
      ],
    },
    plugins: [...plugins],
    server: { fs: { allow: [join(import.meta.dirname, "../..")] } },
    optimizeDeps: {
      include: [
        "leaflet",
        "@mapez/leaflet-wc",
        "@map-worker/toolkit > @mapez/geometry",
        ...dependencies,
      ],
    },
    worker: { format: "es" },
    build: {
      target: "es2022",
      emptyOutDir: true,
      rolldownOptions: {
        input: {
          index: join(root, "index.html"),
          ...Object.fromEntries(files.map(({ source, built }) => [built, join(root, source)])),
        },
        // The worker needs the default exports of its modules.
        preserveEntrySignatures: "strict",
        output: {
          entryFileNames: ({ name }) =>
            files.some(({ built }) => built === name) ? "[name].js" : "assets/[name]-[hash].js",
        },
      },
    },
  }));
}
