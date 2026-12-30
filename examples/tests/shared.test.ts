import { describe, expect, it } from "vitest";

import { union } from "../shared/page/box.ts";
import { withNames } from "../shared/page/files.ts";
import { demoConfig } from "../shared/vite.ts";

const file = (name: string): File => new File([], name);

describe("withNames", () => {
  it("takes the names of the files", () => {
    const [a, b] = [file("a.gpx"), file("b.gpx")];
    expect(withNames([a, b], [])).toEqual([
      { id: "a.gpx", data: a },
      { id: "b.gpx", data: b },
    ]);
  });

  it("counts those that are there already, also among the new ones", () => {
    const files = [file("a.gpx"), file("a.gpx"), file("b.gpx")];
    expect(withNames(files, ["a.gpx", "a.gpx (2)"]).map(({ id }) => id)).toEqual([
      "a.gpx (3)",
      "a.gpx (4)",
      "b.gpx",
    ]);
  });
});

describe("union", () => {
  it("is around both boxes, or the only one", () => {
    expect(union([0, 1, 2, 3], [-1, 2, 1, 9])).toEqual([-1, 1, 2, 9]);
    expect(union(undefined, [0, 1, 2, 3])).toEqual([0, 1, 2, 3]);
    expect(union([0, 1, 2, 3], undefined)).toEqual([0, 1, 2, 3]);
    expect(union(undefined, undefined)).toBeUndefined();
  });
});

describe("demoConfig", () => {
  const configOf = demoConfig({
    root: "/demos/one",
    modules: { VITE_PLUGIN: { source: "worker/plugin.ts", built: "one-plugin" } },
    variables: { VITE_PROXY: { serve: "/proxy", build: "https://example.com/" } },
    dependencies: ["one-parser"],
  });

  it("loads the sources in development", () => {
    const config = configOf({ command: "serve", mode: "development" });
    expect(config.define).toEqual({
      "import.meta.env.VITE_PLUGIN": '"./worker/plugin.ts"',
      "import.meta.env.VITE_PROXY": '"/proxy"',
    });
    expect(config.resolve?.conditions).toContain("@map-worker/source");
    expect(config.optimizeDeps?.include).toContain("one-parser");
  });

  it("builds each module of the worker as a file with a name that stays", () => {
    const config = configOf({ command: "build", mode: "production" });
    expect(config.define).toEqual({
      "import.meta.env.VITE_PLUGIN": '"./one-plugin.js"',
      "import.meta.env.VITE_PROXY": '"https://example.com/"',
    });
    expect(config.resolve?.conditions).not.toContain("@map-worker/source");
    expect(config.build?.rolldownOptions?.input).toEqual({
      index: "/demos/one/index.html",
      "one-plugin": "/demos/one/worker/plugin.ts",
    });
  });
});
