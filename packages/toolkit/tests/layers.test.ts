import { mapLayer, NamedLayers } from "@map-worker/toolkit/drawing";
import { fieldsOf, MemoryStore, readableFeatures } from "@map-worker/toolkit/store";
import { describe, expect, it } from "vitest";

const { signal } = new AbortController();
const storeOf = (name: string) =>
  new MemoryStore([
    { name, fields: [], features: [{ id: `${name}1`, geometry: null, properties: {} }] },
  ]);

describe("NamedLayers", () => {
  it("keeps layers in the order in which they came", () => {
    const layers = new NamedLayers([{ name: "b" }, { name: "a" }]);
    layers.add({ name: "c" });
    expect([...layers].map(({ name }) => name)).toEqual(["b", "a", "c"]);
    expect([layers.has("a"), layers.has("d")]).toEqual([true, false]);
  });

  it("says whether a layer is one of them, and not another with its name", () => {
    const layer = { name: "a" };
    const layers = new NamedLayers([layer]);
    expect([layers.includes(layer), layers.includes({ name: "a" })]).toEqual([true, false]);
    layers.remove("a");
    expect(layers.includes(layer)).toBe(false);
  });

  it("finds one, or says that there is none", () => {
    const layer = { name: "a", title: "A" };
    const layers = new NamedLayers([layer]);
    expect(layers.get("a")).toBe(layer);
    expect(() => layers.get("b")).toThrow(
      expect.objectContaining({ code: "LayerNotDefined", message: 'There is no layer "b"' }),
    );
  });

  it("refuses a second one with the same name, and keeps the first", () => {
    const layer = { name: "a" };
    const layers = new NamedLayers([layer]);
    expect(() => layers.add({ name: "a" })).toThrow(
      expect.objectContaining({ code: "DuplicateLayer", message: 'There is a layer "a" already' }),
    );
    expect(layers.get("a")).toBe(layer);
  });

  it("adds a list, or none of it when a name is taken, also twice in the list", () => {
    const layers = new NamedLayers([{ name: "a" }]);
    layers.addAll([{ name: "b" }, { name: "c" }]);
    for (const names of [
      ["d", "a"],
      ["d", "d"],
    ]) {
      expect(() => layers.addAll(names.map((name) => ({ name })))).toThrow(
        expect.objectContaining({ code: "DuplicateLayer", layer: names[1] }),
      );
    }
    expect([...layers].map(({ name }) => name)).toEqual(["a", "b", "c"]);
  });

  it("takes a list back when another plugin has one of the names", () => {
    const layers = new NamedLayers([{ name: "a" }]);
    const seen: string[][] = [];
    const refuse = (): void => {
      seen.push([...layers].map(({ name }) => name));
      throw new Error("taken");
    };
    expect(() => layers.addAll([{ name: "b" }, { name: "c" }], refuse)).toThrow("taken");
    expect(seen).toEqual([["a", "b", "c"]]);
    expect([...layers].map(({ name }) => name)).toEqual(["a"]);
  });

  it("takes one away, so that its name is free", () => {
    const layer = { name: "a" };
    const layers = new NamedLayers([layer]);
    expect(layers.remove("a")).toBe(layer);
    expect(layers.has("a")).toBe(false);
    expect(() => layers.remove("a")).toThrow(expect.objectContaining({ code: "LayerNotDefined" }));
    layers.add({ name: "a" });
  });
});

describe("mapLayer", () => {
  it("is a layer that can be drawn and clicked, with what else is said of it", () => {
    const layer = mapLayer({ name: "a", title: "A", styles: [{ name: "s", title: "S" }] });
    expect(layer).toEqual({
      name: "a",
      title: "A",
      styles: [{ name: "s", title: "S" }],
      crs: expect.arrayContaining(["EPSG:3857", "EPSG:4326"]),
      queryable: true,
    });
  });
});

describe("readableFeatures", () => {
  it("asks the store of each layer, and cannot edit", async () => {
    const features = readableFeatures(storeOf);
    expect(features.describe("a")?.fields).toEqual([]);
    const { features: found } = await features.query({ layer: "a", limit: 5 }, signal);
    expect(found.map(({ id }) => id)).toEqual(["a1"]);
    expect(await features.count({ layer: "b" }, signal)).toBe(1);
    expect(features.edit).toBeUndefined();
  });
});

describe("fieldsOf", () => {
  it("makes the fields of a store from their types, in their order", () => {
    expect(fieldsOf({ name: "string", count: "integer" })).toEqual([
      { name: "name", type: "string" },
      { name: "count", type: "integer" },
    ]);
  });
});
