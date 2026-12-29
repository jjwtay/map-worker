import type { MapFeature } from "@map-worker/core/plugin";
import { deleteSavedStore, SavedStore, type SavedStoreLayer } from "@map-worker/toolkit/store";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const { signal } = new AbortController();
const layer = "towns";
const town = (id: string): MapFeature => ({
  id,
  geometry: { type: "Point", coordinates: [Number(id), 0] },
  properties: { name: `Town ${id}` },
});
const TOWNS: SavedStoreLayer = {
  name: layer,
  load: async () => ({
    fields: [{ name: "name", type: "string" }],
    features: ["1", "2", "3"].map(town),
  }),
};

const failing = async () => Promise.reject(new Error("not there"));

let names = 0;
/** A name that no other test has, whose features are deleted in the end. */
function newName(): string {
  names += 1;
  const name = `store-${Date.now()}-${names}`;
  onTestFinished(() => deleteSavedStore(name));
  return name;
}

async function open(name: string, ...layers: readonly SavedStoreLayer[]): Promise<SavedStore> {
  const store = await SavedStore.open(name, layers.length === 0 ? [TOWNS] : layers);
  onTestFinished(() => store.close());
  return store;
}

const find = async (store: SavedStore) =>
  (await store.query({ layer, limit: 9 }, signal)).features.map(({ id }) => id);

describe("SavedStore", () => {
  it("loads a layer the first time, and has what was saved later", async () => {
    const name = newName();
    const load = vi.fn(TOWNS.load);
    const first = await open(name, { ...TOWNS, load });
    await first.edit([{ type: "delete", layer, id: "2" }]);
    await first.close();
    const second = await open(name, { ...TOWNS, load });
    expect(await find(second)).toEqual(["1", "3"]);
    expect(second.describe(layer)?.fields).toEqual([{ name: "name", type: "string" }]);
    expect(load).toHaveBeenCalledOnce();
  });

  it("can get other fields later", async () => {
    const name = newName();
    await (await open(name)).close();
    const store = await open(name, { ...TOWNS, fields: [{ name: "people", type: "integer" }] });
    expect(store.describe(layer)?.fields).toEqual([{ name: "people", type: "integer" }]);
  });

  it("is free again when a layer could not be loaded", async () => {
    const name = newName();
    await expect(open(name, { ...TOWNS, load: failing })).rejects.toThrow("not there");
    expect(await find(await open(name))).toEqual(["1", "2", "3"]);
  });

  it("belongs to one at a time, also to be deleted", async () => {
    const name = newName();
    const store = await open(name);
    await expect(open(name)).rejects.toThrow("in use");
    await expect(deleteSavedStore(name)).rejects.toThrow("in use");
    await store.close();
    await deleteSavedStore(name);
    expect(await find(await open(name))).toEqual(["1", "2", "3"]);
  });

  it("changes nothing when an edit cannot be saved", async () => {
    const name = newName();
    const store = await open(name);
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("no space", "QuotaExceededError");
    });
    onTestFinished(() => put.mockRestore());
    await expect(
      store.edit([
        { type: "delete", layer, id: "1" },
        { type: "update", layer, id: "2", properties: { name: "x" } },
      ]),
    ).rejects.toThrow("no space");
    put.mockRestore();
    expect(await find(store)).toEqual(["1", "2", "3"]);
    await store.edit([{ type: "delete", layer, id: "3" }]);
    await store.close();
    expect(await find(await open(name))).toEqual(["1", "2"]);
  });

  it("shows an edit once it is saved, and makes several one after the other", async () => {
    const store = await open(newName());
    const one = store.edit([{ type: "delete", layer, id: "1" }]);
    const again = store.edit([{ type: "delete", layer, id: "1" }]);
    const other = store.edit([{ type: "delete", layer, id: "2" }]);
    expect(await find(store)).toEqual(["1", "2", "3"]);
    await one;
    await expect(again).rejects.toMatchObject({ code: "FeatureNotFound" });
    await other;
    expect(await find(store)).toEqual(["3"]);
  });
});
