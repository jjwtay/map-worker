import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packagesDir = fileURLToPath(new URL("../../packages/", import.meta.url));

interface Manifest {
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

const packages = globSync("*/package.json", { cwd: packagesDir }).map((file) => ({
  dir: path.join(packagesDir, path.dirname(file)),
  manifest: JSON.parse(readFileSync(path.join(packagesDir, file), "utf8")) as Manifest,
}));

/** The npm packages that the modules under `dir` import, types included. */
function importedPackages(dir: string): string[] {
  const names = globSync("src/**/*.ts", { cwd: dir }).flatMap((file) =>
    [
      ...readFileSync(path.join(dir, file), "utf8").matchAll(
        /^(?:import|export|\}) [^;]*?from "((?:@[^/"]+\/)?[^./"][^/"]*)[^"]*";/gm,
      ),
    ].map((match) => match[1] ?? ""),
  );
  return [...new Set(names)].filter((name) => !name.startsWith("node:")).toSorted();
}

describe("the packages", () => {
  it("are found, with their imports", () => {
    expect(packages).toHaveLength(15);
    const importsOf = (name: string) =>
      importedPackages(packages.find(({ manifest }) => manifest.name === name)?.dir ?? "");
    // The core knows no protocol.
    expect(importsOf("@map-worker/core")).toEqual([]);
    // Nor does what the plugins share, nor the features.
    expect(importsOf("@map-worker/toolkit")).toEqual(["@map-worker/core", "@mapez/geometry"]);
    expect(importsOf("@map-worker/features")).toEqual(["@map-worker/core", "@map-worker/toolkit"]);
    expect(importsOf("@map-worker/kml")).toEqual([
      "@kml-ts/geojson",
      "@kml-ts/parser",
      "@kml-ts/zip-adapter-fflate",
      "@map-worker/core",
      "@map-worker/toolkit",
      "@xmlez/adapter-sax",
    ]);
    expect(importsOf("@map-worker/cap-alerts")).toEqual([
      "@cap-alerts-ts/feed",
      "@cap-alerts-ts/geojson",
      "@cap-alerts-ts/lifecycle",
      "@cap-alerts-ts/parser",
      "@cap-alerts-ts/symbols",
      "@map-worker/core",
      "@map-worker/toolkit",
      "@xmlez/adapter-sax",
    ]);
    expect(importsOf("@map-worker/aixm")).toEqual([
      "@aixm-ts/geojson",
      "@aixm-ts/parser",
      "@aixm-ts/symbols",
      "@map-worker/core",
      "@map-worker/toolkit",
      "@xmlez/adapter-sax",
    ]);
    expect(importsOf("@map-worker/gpx")).toEqual([
      "@gpx-ts/extensions",
      "@gpx-ts/parser",
      "@gpx-ts/stats",
      "@map-worker/core",
      "@map-worker/toolkit",
      "@xmlez/adapter-sax",
    ]);
    expect(importsOf("@map-worker/shapefile")).toEqual([
      "@map-worker/core",
      "@map-worker/toolkit",
      "@shapefile-ts/geojson",
      "@shapefile-ts/parser",
      "@shapefile-ts/zip-adapter-fflate",
    ]);
    expect(importsOf("@map-worker/sld")).toEqual([
      "@map-worker/core",
      "@map-worker/toolkit",
      "@sld-ts/evaluate",
      "@sld-ts/parser",
      "@xmlez/adapter",
      "@xmlez/adapter-sax",
    ]);
    expect(importsOf("@map-worker/wfs")).toEqual(["@map-worker/core"]);
    // Nor does the one for 3D know a globe.
    expect(importsOf("@map-worker/view")).toEqual(["@map-worker/core"]);
    expect(importsOf("@map-worker/wms")).toEqual([
      "@map-worker/core",
      "@wms-ts/request",
      "@wms-ts/wms130",
    ]);
    expect(importsOf("@map-worker/xyz")).toEqual(["@map-worker/core", "@wmts-ts/grid"]);
    expect(importsOf("@map-worker/wmts")).toEqual([
      "@map-worker/core",
      "@wmts-ts/grid",
      "@wmts-ts/parser",
      "@wmts-ts/wmts100",
    ]);
  });

  // The type declarations keep type-only imports, so those have to be installed too.
  it.each(packages.map(({ dir, manifest }) => [manifest.name, dir, manifest] as const))(
    "%s declares every package it imports",
    (_, dir, manifest) => {
      const declared = { ...manifest.dependencies, ...manifest.peerDependencies };
      // The types of a package can be a package of their own, such as `@types/geojson`.
      const isDeclared = (name: string) => name in declared || `@types/${name}` in declared;
      expect(importedPackages(dir).filter((name) => !isDeclared(name))).toEqual([]);
    },
  );
});
