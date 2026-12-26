import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { API_PACKAGES, extractApi, PACKAGE_PAGES } from "../scripts/api.ts";
import { ROOT } from "./sample.ts";

interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly exports: Readonly<Record<string, unknown>>;
}

const published = globSync("packages/*/package.json", { cwd: ROOT })
  .map((file) => JSON.parse(readFileSync(path.join(ROOT, file), "utf8")) as Manifest)
  .filter((manifest) => manifest.private !== true);

describe("API_PACKAGES", () => {
  it("covers every entry point that is published, but for the servers", () => {
    const entries = published.flatMap(({ name, exports }) =>
      Object.keys(exports)
        .filter((entry) => entry !== "./server")
        .map((entry) => name + entry.slice(1)),
    );
    expect(API_PACKAGES.map(({ name }) => name).toSorted()).toEqual(entries.toSorted());
  });

  it("has a page for each package", () => {
    expect(PACKAGE_PAGES.map(({ name }) => name).toSorted()).toEqual(
      published.map(({ name }) => name).toSorted(),
    );
  });
});

describe("extractApi", () => {
  it("reads the entry points of one package apart", () => {
    const [core, plugin] = extractApi(API_PACKAGES, { root: ROOT });
    const names = (of: typeof core) => of?.exports.map(({ name }) => name);
    expect(names(core)).toContain("MapWorker");
    expect(names(core)).not.toContain("LayerPlugin");
    expect(names(plugin)).toContain("LayerPlugin");
    expect(names(plugin)).not.toContain("MapWorker");
    expect(plugin?.description).toContain("layer plugins");
  }, 60_000);
});
