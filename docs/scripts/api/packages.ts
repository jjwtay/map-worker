/** Which entry points the site documents, and where their source is linked. */
import type { ApiPackageEntry } from "./model.ts";

/**
 * The entry points the site documents, in sidebar order. Those that are named `server` are not
 * here: the package loads them itself, and nobody imports them.
 */
export const API_PACKAGES: readonly ApiPackageEntry[] = [
  { name: "@map-worker/core", slug: "core", dir: "packages/core" },
  {
    name: "@map-worker/core/plugin",
    slug: "core-plugin",
    dir: "packages/core",
    entry: "src/plugin.ts",
    description: "For the modules of layer plugins and image caches, which run in the worker.",
  },
  {
    name: "@map-worker/core/protocol",
    slug: "core-protocol",
    dir: "packages/core",
    entry: "src/protocol.ts",
    description:
      "For a protocol of your own. **It can change** until WMS, XYZ and WMTS work with it.",
  },
  { name: "@map-worker/avwx", slug: "avwx", dir: "packages/avwx" },
  {
    name: "@map-worker/avwx/plugin",
    slug: "avwx-plugin",
    dir: "packages/avwx",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/cap-alerts", slug: "cap-alerts", dir: "packages/cap-alerts" },
  {
    name: "@map-worker/cap-alerts/plugin",
    slug: "cap-alerts-plugin",
    dir: "packages/cap-alerts",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/aixm", slug: "aixm", dir: "packages/aixm" },
  {
    name: "@map-worker/aixm/plugin",
    slug: "aixm-plugin",
    dir: "packages/aixm",
    entry: "src/plugin.ts",
    description: "The module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/gpx", slug: "gpx", dir: "packages/gpx" },
  {
    name: "@map-worker/gpx/plugin",
    slug: "gpx-plugin",
    dir: "packages/gpx",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/features", slug: "features", dir: "packages/features" },
  {
    name: "@map-worker/features/plugin",
    slug: "features-plugin",
    dir: "packages/features",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/kml", slug: "kml", dir: "packages/kml" },
  {
    name: "@map-worker/kml/plugin",
    slug: "kml-plugin",
    dir: "packages/kml",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/shapefile", slug: "shapefile", dir: "packages/shapefile" },
  {
    name: "@map-worker/shapefile/plugin",
    slug: "shapefile-plugin",
    dir: "packages/shapefile",
    entry: "src/plugin.ts",
    description: "For the module of the plugin, which runs in the worker.",
  },
  { name: "@map-worker/sld", slug: "sld", dir: "packages/sld" },
  { name: "@map-worker/toolkit", slug: "toolkit", dir: "packages/toolkit" },
  {
    name: "@map-worker/toolkit/drawing",
    slug: "toolkit-drawing",
    dir: "packages/toolkit",
    entry: "src/drawing.ts",
    description: "For layer plugins of your own that draw shapes, which run in the worker.",
  },
  {
    name: "@map-worker/toolkit/live",
    slug: "toolkit-live",
    dir: "packages/toolkit",
    entry: "src/live.ts",
    description:
      "For layer plugins of your own with reports that come and go, which run in the worker.",
  },
  {
    name: "@map-worker/toolkit/loading",
    slug: "toolkit-loading",
    dir: "packages/toolkit",
    entry: "src/loading.ts",
    description: "For layer plugins of your own that load files, which run in the worker.",
  },
  {
    name: "@map-worker/toolkit/store",
    slug: "toolkit-store",
    dir: "packages/toolkit",
    entry: "src/store.ts",
    description: "For layer plugins of your own that keep features, which run in the worker.",
  },
  { name: "@map-worker/view", slug: "view", dir: "packages/view" },
  {
    name: "@map-worker/view/plugin",
    slug: "view-plugin",
    dir: "packages/view",
    entry: "src/plugin.ts",
    description: "For layer plugins that draw for a camera, which run in the worker.",
  },
  { name: "@map-worker/wfs", slug: "wfs", dir: "packages/wfs" },
  { name: "@map-worker/wms", slug: "wms", dir: "packages/wms" },
  { name: "@map-worker/wmts", slug: "wmts", dir: "packages/wmts" },
  { name: "@map-worker/xyz", slug: "xyz", dir: "packages/xyz" },
];

/** The packages that have a page of their own, which is their README. */
export const PACKAGE_PAGES: readonly ApiPackageEntry[] = API_PACKAGES.filter(
  ({ entry }) => entry === undefined,
);

/** The repository the site links to. */
export const REPOSITORY = "https://github.com/jjwtay/map-worker";
