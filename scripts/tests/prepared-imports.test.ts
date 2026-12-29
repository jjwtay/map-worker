import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import config from "../../vitest.browser.config.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** What a module imports from npm when it runs, so without its types. */
function importsWhenRun(source: string): readonly string[] {
  return [
    ...source.matchAll(
      /^(?:import|export) (?!type )(?:\{([^}]*)\}|[^;{]*?) from "([^."][^"]*)";/gm,
    ),
  ]
    .filter(([, names]) => names === undefined || /(?:^|,)\s*(?!type\s)\w/.test(names))
    .map(([, , from]) => from ?? "")
    .filter((from) => !from.startsWith("@map-worker/") && !from.startsWith("node:"));
}

it("leaves out types", () => {
  const source = `import { type A, b } from "one";
import { type C } from "two";
import type { D } from "three";
import {
  type E,
  f,
} from "four/five";
import { g } from "./six.js";
`;
  expect(importsWhenRun(source)).toEqual(["one", "four/five"]);
});

// Vite would find them too late, and load the page again in the middle of a test. That only happens
// without its cache, so mostly not before CI.
it("prepares all that the packages import for the browser tests", () => {
  const prepared = new Set(
    config.optimizeDeps?.include?.map((name) => name.split(" > ").at(-1) ?? name),
  );
  const imported = globSync("packages/*/src/**/*.ts", { cwd: root }).flatMap((file) =>
    importsWhenRun(readFileSync(`${root}/${file}`, "utf8")),
  );
  expect(imported).toContain("@gpx-ts/parser");
  expect([...new Set(imported)].filter((name) => !prepared.has(name))).toEqual([]);
});
