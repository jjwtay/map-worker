import { defaultClientConditions, defineConfig } from "vite";

/** For `npm run demo`, which runs on the sources of the packages. */
export default defineConfig({
  root: import.meta.dirname,
  resolve: { conditions: ["@map-worker/source", ...defaultClientConditions] },
  server: { fs: { allow: ["../../../.."] } },
});
