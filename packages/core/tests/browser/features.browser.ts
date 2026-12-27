import { MapWorker, type PluginHandle } from "@map-worker/core";
import type { FeatureEdit, FeatureFilter } from "@map-worker/core/protocol";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ask, type AskClient } from "./plugins/ask-client.js";
import type { PaintContract } from "./plugins/paint-contract.js";
import type { PlacesContract } from "./plugins/places-contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const urlOf = (name: string): string => new URL(`./plugins/${name}.ts`, here).href;

const addPlaces = (
  worker: MapWorker,
  options: PlacesContract["options"],
): Promise<PluginHandle<PlacesContract>> =>
  worker.addPlugin<PlacesContract>({ url: urlOf("places"), options });

interface Started {
  readonly worker: MapWorker;
  readonly client: AskClient;
  readonly towns: PluginHandle<PlacesContract>;
  readonly calls: () => Promise<readonly string[]>;
}

/** A worker with the layer `towns`, which was added to a protocol. */
async function start(options: { readonly readOnly?: boolean } = {}): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const client = await worker.addProtocol(ask(urlOf("ask")));
  const towns = await addPlaces(worker, { name: "towns", ...options });
  await client.link.addLayers(towns);
  return { worker, client, towns, calls: () => towns.request({ type: "places:calls" }) };
}

const more = (value: number): FeatureFilter => ({ op: ">", field: "people", value });
const remove = (id: string, layer = "towns"): FeatureEdit => ({ type: "delete", layer, id });

describe("the features of a layer", () => {
  it("are described, queried and counted", async () => {
    const { client } = await start();
    expect(await client.describe("towns")).toMatchObject({
      fields: [{ name: "people", type: "integer" }],
    });
    expect(await client.query({ layer: "towns", limit: 1, offset: 1 })).toEqual({
      features: [
        {
          id: "2",
          geometry: { type: "Point", coordinates: [2, 50] },
          properties: { people: 2000 },
        },
      ],
      more: true,
    });
    expect(await client.count({ layer: "towns" })).toBe(3);
  });

  it("are only there for protocols that have the layer", async () => {
    const { worker, client } = await start();
    await addPlaces(worker, { name: "villages" });
    const missing = { code: "LayerNotDefined", layer: "villages" };
    await expect(client.describe("villages")).rejects.toMatchObject(missing);
    await expect(client.query({ layer: "villages", limit: 1 })).rejects.toMatchObject(missing);
    await expect(client.count({ layer: "villages" })).rejects.toMatchObject(missing);
    await expect(client.edit(remove("1", "villages"))).rejects.toMatchObject(missing);
  });

  it("are not there when the plugin or the layer has none", async () => {
    const { worker, client } = await start();
    const url = urlOf("paint");
    const paint = await worker.addPlugin<PaintContract>({ url, options: { names: ["red"] } });
    await client.link.addLayers(paint);
    for (const layer of ["red", "towns-group"]) {
      await expect(client.count({ layer })).rejects.toMatchObject({
        code: "FeaturesNotSupported",
        layer,
      });
    }
  });

  it("tell a protocol whether they can be edited", async () => {
    const { worker, client } = await start();
    const url = urlOf("paint");
    await client.link.addLayers(await addPlaces(worker, { name: "old", readOnly: true }));
    await client.link.addLayers(
      await worker.addPlugin<PaintContract>({ url, options: { names: ["red"] } }),
    );
    const offered = await client.offered();
    expect(offered.map(({ features }) => features)).toEqual(["edit", "read", undefined]);
  });
});

describe("a query", () => {
  it("is refused when the layer does not have what it asks for", async () => {
    const { client, calls } = await start();
    const layer = "towns";
    const invalid = { code: "InvalidFilter", layer };
    const filters: readonly FeatureFilter[] = [
      { op: "isNull", field: "people" },
      { op: "and", filters: [more(1), { op: "=", field: "people", value: 1 }] },
      { op: "not", filter: { op: ">", field: "size", value: 1 } },
    ];
    for (const filter of filters) {
      await expect(client.query({ layer, limit: 1, filter })).rejects.toMatchObject(invalid);
      await expect(client.count({ layer, filter })).rejects.toMatchObject(invalid);
    }
    for (const wrong of [
      { fields: ["size"] },
      { sortBy: [{ field: "size" }] },
      { limit: -1 },
      { limit: 1.5 },
      { offset: -1 },
    ]) {
      await expect(client.query({ layer, limit: 1, ...wrong })).rejects.toMatchObject(invalid);
    }
    expect(await calls()).toEqual([]);
    await client.query({ layer, limit: 1, filter: { op: "and", filters: [more(1)] } });
    expect(await calls()).toEqual(["query"]);
  });

  it("is stopped when its time is over or nobody waits", async () => {
    const { client, calls } = await start();
    const endless = { layer: "towns", limit: 1, filter: { op: "not", filter: more(1) } } as const;
    await expect(client.query(endless, { timeoutMs: 50 })).rejects.toMatchObject({
      code: "Timeout",
    });
    const abort = new AbortController();
    const waiting = client.query(endless, { signal: abort.signal });
    await vi.waitFor(async () => expect(await calls()).toHaveLength(3));
    abort.abort(new Error("enough"));
    await expect(waiting).rejects.toThrow("enough");
    await vi.waitFor(async () =>
      expect(await calls()).toEqual(["query", "stopped", "query", "stopped"]),
    );
  });
});

describe("edits", () => {
  it("change the features, and tell that images are outdated", async () => {
    const { client } = await start();
    const outdated = vi.fn();
    client.link.on("outdated", outdated);
    const answer = await client.edit(
      { type: "insert", layer: "towns", feature: { geometry: null, properties: { people: 5 } } },
      { type: "update", layer: "towns", id: "1", properties: { people: 7 } },
      remove("2"),
    );
    expect(answer).toEqual({ ids: ["new", "1", "2"] });
    const { features } = await client.query({ layer: "towns", limit: 9 });
    expect(features.map(({ id, properties }) => [id, properties["people"]])).toEqual([
      ["1", 7],
      ["3", 3000],
      ["new", 5],
    ]);
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "towns" });
  });

  it("that the plugin refuses change nothing, and give its error", async () => {
    const { client } = await start();
    await expect(client.edit(remove("1"), remove("9"))).rejects.toMatchObject({
      code: "FeatureNotFound",
      layer: "towns",
    });
    // The class of the error is not that of the core here.
    const feature = { id: "bad", geometry: null, properties: {} };
    await expect(client.edit({ type: "insert", layer: "towns", feature })).rejects.toMatchObject({
      code: "InvalidFeature",
      message: "a bad id",
    });
    expect(await client.count({ layer: "towns" })).toBe(3);
  });

  it("are refused for properties that the layer does not have", async () => {
    const { client, calls } = await start();
    const properties = { size: 1 };
    const invalid = { code: "InvalidFeature", layer: "towns" };
    await expect(
      client.edit({ type: "update", layer: "towns", id: "1", properties }),
    ).rejects.toMatchObject(invalid);
    await expect(
      client.edit({ type: "insert", layer: "towns", feature: { geometry: null, properties } }),
    ).rejects.toMatchObject(invalid);
    expect(await calls()).toEqual([]);
  });

  it("are refused when the features can only be read", async () => {
    const { client } = await start({ readOnly: true });
    await expect(client.edit(remove("1"))).rejects.toMatchObject({
      code: "NotEditable",
      layer: "towns",
    });
  });

  it("are refused for the layers of several plugins together", async () => {
    const { worker, client, calls } = await start();
    await client.link.addLayers(await addPlaces(worker, { name: "villages" }));
    await expect(client.edit(remove("1"), remove("1", "villages"))).rejects.toMatchObject({
      code: "NotEditable",
      layer: "villages",
    });
    expect(await calls()).toEqual([]);
    await client.edit(remove("1", "villages"));
  });

  it("can be none", async () => {
    const { client } = await start();
    expect(await client.edit()).toEqual({ ids: [] });
  });
});
