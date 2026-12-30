import type { FileStatus } from "@map-worker/toolkit";
import { checkAddress, LayerFiles } from "@map-worker/toolkit/loading";
import { describe, expect, expectTypeOf, it } from "vitest";

interface Source {
  readonly id: string;
  readonly data: Blob | string;
}
const source = (id: string, data: Blob | string = new Blob()): Source => ({ id, data });
const make = ({ id }: Source) => ({ id, isNew: true });
const idsOf = (files: Iterable<{ readonly id: string }>) => Array.from(files, ({ id }) => id);

/** What an application can show for any plugin with files. */
const textOf = (status: FileStatus): string => {
  switch (status.type) {
    case "loading":
      return status.total === undefined
        ? `${status.bytes} bytes`
        : `${(100 * status.bytes) / status.total} %`;
    case "loaded":
      return `${status.features} features, ${status.problems} problems`;
    case "failed":
      return `${status.message}, after ${status.features} features`;
  }
};

describe("LayerFiles", () => {
  it("makes files in their order, and finds them by their ids", () => {
    const files = new LayerFiles(make);
    const added = files.add([source("b"), source("a")]);
    files.add([source("c", "https://a.example/c.gpx")]);
    expect(idsOf(files)).toEqual(["b", "a", "c"]);
    expect(files.get("a")).toBe(added[1]);
    expect([files.includes(files.get("a")), files.includes(make(source("a")))]).toEqual([
      true,
      false,
    ]);
  });

  it("adds all of a list or nothing", () => {
    const made: string[] = [];
    const files = new LayerFiles(({ id }: Source) => {
      made.push(id);
      return { id };
    });
    files.add([source("a")]);
    const taken = expect.objectContaining({
      name: "MapWorkerError",
      code: "PluginFailed",
      message: 'There is a file "a" already',
    });
    expect(() => files.add([source("b"), source("a")])).toThrow(taken);
    expect(() => files.add([source("b"), source("b")])).toThrow('There is a file "b" already');
    expect(() => files.add([source("b"), source("c", "c.gpx")])).toThrow(/complete address/);
    expect([idsOf(files), made]).toEqual([["a"], ["a"]]);
  });

  it("takes one away, and says when there is none, and in which layer", () => {
    const files = new LayerFiles(make, "rides");
    const [file] = files.add([source("a")]);
    expect(files.remove("a")).toBe(file);
    const missing = expect.objectContaining({
      code: "PluginFailed",
      message: 'There is no file "a"',
      layer: "rides",
    });
    expect(() => files.get("a")).toThrow(missing);
    expect(() => files.remove("a")).toThrow(missing);
    expect(idsOf(files.add([source("a")]))).toEqual(["a"]);
  });
});

describe("checkAddress", () => {
  it("only refuses addresses that a worker cannot complete", () => {
    expect(() => checkAddress(new Blob())).not.toThrow();
    expect(() => checkAddress("https://a.example/a")).not.toThrow();
    expect(() => checkAddress("/a.kml")).toThrow(
      '"/a.kml" is not a complete address, which the worker needs',
    );
  });
});

describe("FileStatus", () => {
  it("can be shown for any plugin with the same code", () => {
    type Own = FileStatus<{ readonly read: number }, { readonly seen: boolean }>;
    const own: Own = { type: "loaded", milliseconds: 1, features: 2, problems: 0, read: 5 };
    expect(textOf(own)).toBe("2 features, 0 problems");
    expect(textOf({ type: "loading", bytes: 1, total: 4 })).toBe("25 %");
    expectTypeOf<Own>().toExtend<FileStatus>();
    expectTypeOf<Extract<Own, { type: "loaded" }>["read"]>().toEqualTypeOf<number>();
    expectTypeOf<Extract<Own, { type: "loading" }>["seen"]>().toEqualTypeOf<boolean>();
    expectTypeOf<FileStatus>().not.toExtend<Own>();
  });
});
