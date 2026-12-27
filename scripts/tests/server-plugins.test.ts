import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packagesDir = fileURLToPath(new URL("../../packages/", import.meta.url));
const servers = globSync("*/src/server.ts", { cwd: packagesDir }).filter(
  (file) => !file.startsWith("core/"),
);

describe("the server plugins", () => {
  it("are found", () => {
    expect(servers.toSorted()).toEqual(
      ["view", "wfs", "wms", "wmts", "xyz"].map((name) => `${name}/src/server.ts`),
    );
  });

  // Bundlers copy such a file as it is, so an import that is still there would not be found.
  it.each(servers)("%s only imports types", (file) => {
    const source = readFileSync(`${packagesDir}${file}`, "utf8");
    const imports = source.match(/^(?:import|export)\b[^;]*?from "[^"]+"|^import "|\bimport\(/gm);
    expect(imports?.filter((line) => !line.startsWith("import type "))).toEqual([]);
  });
});
