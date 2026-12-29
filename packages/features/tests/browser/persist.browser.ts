import { MapWorker, type PluginHandle } from "@map-worker/core";
import {
  deleteSavedFeatures,
  type FeatureLayer,
  features,
  type FeaturesContract,
} from "@map-worker/features";
import { wfs, type WfsClient } from "@map-worker/wfs";
import { describe, expect, it, onTestFinished } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;

const typeName = "towns";
const town = (id: number, name = `Town ${id}`) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "Point", coordinates: [id, id] },
  properties: { name },
});
const data = { type: "FeatureCollection", features: [1, 2, 3].map((id) => town(id)) } as const;
const TOWNS: FeatureLayer = { name: typeName, data };

let names = 0;
/** A name that no other test has, whose features are deleted in the end. */
function newName(): string {
  names += 1;
  const name = `test-${Date.now()}-${names}`;
  onTestFinished(() => deleteSavedFeatures(name));
  return name;
}

interface Started {
  readonly worker: MapWorker;
  readonly client: WfsClient;
  readonly plugin: PluginHandle<FeaturesContract>;
}

async function start(persist: string | undefined, ...layers: FeatureLayer[]): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const saved = persist === undefined ? {} : { persist };
  const plugin = await worker.use(
    features({ url, layers: layers.length === 0 ? [TOWNS] : layers, ...saved }),
  );
  const client = await worker.addProtocol(wfs());
  await client.addLayers(plugin);
  return { worker, client, plugin };
}

const namesOf = async (client: WfsClient, type = typeName) =>
  (await client.getFeature({ typeName: type })).features.map(({ id, properties }) => [
    id,
    properties["name"],
  ]);

describe("features that are saved", () => {
  it("are there again in the next worker, with all edits", async () => {
    const persist = newName();
    const first = await start(persist);
    await first.client.transaction({
      insert: [{ typeName, geometry: null, properties: { name: "New" } }],
      update: [
        {
          typeName,
          id: "2",
          geometry: { type: "Point", coordinates: [9, 9] },
          properties: { name: "Moved" },
        },
      ],
      delete: [{ typeName, id: "1" }],
    });
    const before = await first.client.getFeature({ typeName });
    first.worker.close();
    const second = await start(persist);
    expect(await second.client.getFeature({ typeName })).toEqual(before);
    expect(await namesOf(second.client)).toEqual([
      ["2", "Moved"],
      ["3", "Town 3"],
      ["4", "New"],
    ]);
    expect(await second.client.countFeatures({ typeName, bbox: [9, 9, 9, 9] })).toBe(1);
  });

  it("are not replaced by the data to begin with, also when all were deleted", async () => {
    const persist = newName();
    const first = await start(persist);
    await first.client.transaction({
      delete: ["1", "2", "3"].map((id) => ({ typeName, id })),
    });
    first.worker.close();
    // It would fail if it was loaded.
    const second = await start(persist, { name: typeName, data: "/fake-files/missing.geojson" });
    expect(await second.client.countFeatures({ typeName })).toBe(0);
    // Nor are the ids used again.
    const { insertedIds } = await second.client.transaction({
      insert: [{ typeName, geometry: null, properties: { name: "x" } }],
    });
    expect(insertedIds).toEqual(["4"]);
  });

  it("are only those of the layers that were there, and others are loaded", async () => {
    const persist = newName();
    (await start(persist)).worker.close();
    const lakes = {
      name: "lakes",
      data: { type: "FeatureCollection", features: [town(7, "Lake")] },
    } as const;
    const second = await start(persist, { name: typeName }, lakes);
    expect(await namesOf(second.client)).toHaveLength(3);
    expect(await namesOf(second.client, "lakes")).toEqual([["7", "Lake"]]);
    second.worker.close();
    const third = await start(persist, { name: "lakes" });
    expect(await namesOf(third.client, "lakes")).toEqual([["7", "Lake"]]);
  });

  it("can get other fields later", async () => {
    const persist = newName();
    (await start(persist)).worker.close();
    const { client } = await start(persist, {
      name: typeName,
      fields: [
        { name: "name", type: "string" },
        { name: "people", type: "integer" },
      ],
    });
    await client.transaction({ update: [{ typeName, id: "1", properties: { people: 5 } }] });
    const { features: found } = await client.getFeature({ typeName, ids: ["1", "2"] });
    expect(found.map(({ properties }) => properties)).toEqual([
      { name: "Town 1", people: 5 },
      { name: "Town 2", people: null },
    ]);
  });

  it("begin again once they are deleted", async () => {
    const persist = newName();
    const { client, plugin } = await start(persist);
    await client.transaction({ delete: [{ typeName, id: "1" }] });
    await plugin.remove();
    await deleteSavedFeatures(persist);
    expect(await namesOf((await start(persist)).client)).toHaveLength(3);
  });

  it("belong to one worker at a time", async () => {
    const persist = newName();
    const { plugin } = await start(persist);
    const inUse = expect.stringContaining("in use");
    await expect(start(persist)).rejects.toMatchObject({ message: inUse });
    await expect(deleteSavedFeatures(persist)).rejects.toMatchObject({ message: inUse });
    await plugin.remove();
    await start(persist);
  });

  it("are free again when the plugin could not start", async () => {
    const persist = newName();
    const bad = { name: typeName, data: "/fake-files/missing.geojson" };
    await expect(start(persist, bad)).rejects.toMatchObject({ code: "PluginNotLoaded" });
    expect(await namesOf((await start(persist)).client)).toHaveLength(3);
  });

  it("are not there without a name", async () => {
    const first = await start(undefined);
    await first.client.transaction({ delete: [{ typeName, id: "1" }] });
    first.worker.close();
    expect(await namesOf((await start(undefined)).client)).toHaveLength(3);
  });
});
