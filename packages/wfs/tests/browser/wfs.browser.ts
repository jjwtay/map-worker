import { MapWorker, type PluginHandle } from "@map-worker/core";
import { features, type FeaturesContract } from "@map-worker/features";
import { wfs, type WfsClient, type WfsOptions } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const urlOf = (name: string): string => new URL(`./plugins/${name}.ts`, here).href;

const town = (id: number) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "Point", coordinates: [id, id] },
  properties: { name: `Town ${id}`, people: 1000 - id },
});

const at = (x: number) => ({ type: "Point", coordinates: [x, x] }) as const;

interface Started {
  readonly worker: MapWorker;
  readonly client: WfsClient;
  readonly plugin: PluginHandle<FeaturesContract>;
}

/** A worker whose layer `towns` has five of them, in WFS. */
async function start(options?: WfsOptions): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const data = { type: "FeatureCollection", features: [1, 2, 3, 4, 5].map(town) } as const;
  const plugin = await worker.use(
    features({ url: urlOf("features"), layers: [{ name: "towns", title: "All towns", data }] }),
  );
  const client = await worker.addProtocol(wfs(options));
  await client.addLayers(plugin);
  return { worker, client, plugin };
}

const idsOf = (found: { readonly features: readonly { readonly id: string }[] }): string =>
  found.features.map(({ id }) => id).join("");

describe("the feature types", () => {
  it("are the layers that have features, with their fields", async () => {
    const { worker, client } = await start();
    await client.addLayers(await worker.addPlugin({ url: urlOf("group") }));
    expect(await client.getFeatureTypes()).toEqual([
      {
        name: "towns",
        title: "All towns",
        fields: [
          { name: "name", type: "string" },
          { name: "people", type: "integer" },
        ],
        filters: expect.arrayContaining(["and", "=", "like"]),
        editable: true,
      },
      {
        name: "inner",
        title: "The inner",
        bounds: [1, 2, 3, 4],
        fields: [],
        geometryType: "Point",
        filters: ["="],
        editable: false,
      },
    ]);
  });

  it("follow the layers of the plugins, which an event tells", async () => {
    const { worker, client } = await start();
    const changed = vi.fn();
    client.on("featureTypes", changed);
    const plugin = await worker.addPlugin({ url: urlOf("group") });
    const { remove } = await client.addLayers(plugin);
    await plugin.request({ type: "more" });
    const names = async () => (await client.getFeatureTypes()).map(({ name }) => name);
    expect(await names()).toEqual(["towns", "inner", "second"]);
    await remove();
    expect(await names()).toEqual(["towns"]);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("cannot be of a plugin without features", async () => {
    const { worker, client } = await start();
    const plain = await worker.addPlugin({ url: urlOf("plain") });
    await expect(client.addLayers(plain)).rejects.toMatchObject({
      code: "FeaturesNotSupported",
      message: expect.stringContaining("plain"),
    });
  });
});

describe("getFeature", () => {
  it("gives GeoJSON", async () => {
    const { client } = await start();
    expect(await client.getFeature({ typeName: "towns", ids: ["2"] })).toEqual({
      type: "FeatureCollection",
      features: [{ ...town(2), id: "2" }],
    });
  });

  it("looks for boxes and conditions, sorted, and gives only some properties", async () => {
    const { client } = await start();
    const found = await client.getFeature({
      typeName: "towns",
      bbox: [2, 2, 5, 5],
      filter: { op: ">", field: "people", value: 995 },
      sortBy: [{ field: "people" }],
      properties: ["people"],
      geometry: false,
    });
    expect(idsOf(found)).toBe("432");
    expect(found.features[0]).toEqual({
      type: "Feature",
      id: "4",
      geometry: null,
      properties: { people: 996 },
    });
  });

  it("has pages, each of which tells where the next one starts", async () => {
    const { client } = await start();
    const pages: string[] = [];
    let startIndex: number | undefined = 0;
    while (startIndex !== undefined) {
      const page = await client.getFeature({ typeName: "towns", count: 2, startIndex });
      pages.push(idsOf(page));
      startIndex = page.nextStartIndex;
    }
    expect(pages).toEqual(["12", "34", "5"]);
  });

  it("never gives more than the limits of the protocol", async () => {
    const { client } = await start({ defaultCount: 2, maxCount: 3 });
    const page = async (more: object) => {
      const found = await client.getFeature({ typeName: "towns", ...more });
      return [idsOf(found), found.nextStartIndex];
    };
    expect(await page({})).toEqual(["12", 2]);
    expect(await page({ count: 9 })).toEqual(["123", 3]);
    expect(await page({ count: 9, startIndex: 3 })).toEqual(["45", undefined]);
    // A small maximum is one for the default too.
    const small = await start({ maxCount: 1 });
    expect(idsOf(await small.client.getFeature({ typeName: "towns" }))).toBe("1");
  });

  it("refuses numbers that cannot be right, and says what a layer does not have", async () => {
    const { client } = await start();
    const get = (more: object) => expect(client.getFeature({ typeName: "towns", ...more })).rejects;
    await get({ count: -1 }).toBeInstanceOf(RangeError);
    await get({ count: 1.5 }).toBeInstanceOf(RangeError);
    await get({ startIndex: -1 }).toBeInstanceOf(RangeError);
    await get({ typeName: "nothing" }).toMatchObject({ code: "LayerNotDefined" });
    await get({ properties: ["size"] }).toMatchObject({ code: "InvalidFilter" });
    expect(() => wfs({ maxCount: 0 })).toThrow(RangeError);
    expect(() => wfs({ defaultCount: 0.5 })).toThrow(RangeError);
  });

  it("stops when it takes too long or is aborted", async () => {
    const { worker, client } = await start({ timeoutMs: 50 });
    await client.addLayers(await worker.addPlugin({ url: urlOf("group") }));
    await expect(client.getFeature({ typeName: "inner" })).rejects.toMatchObject({
      code: "Timeout",
    });
    const signal = AbortSignal.abort(new Error("enough"));
    await expect(client.getFeature({ typeName: "inner", signal })).rejects.toThrow("enough");
  });
});

describe("countFeatures", () => {
  it("counts all, or those that are looked for", async () => {
    const { client } = await start({ maxCount: 1 });
    expect(await client.countFeatures({ typeName: "towns" })).toBe(5);
    expect(
      await client.countFeatures({
        typeName: "towns",
        bbox: [0, 0, 3, 3],
        filter: { op: "like", field: "name", pattern: "Town%" },
      }),
    ).toBe(3);
  });
});

describe("transaction", () => {
  const typeName = "towns";

  it("inserts, updates and deletes at once, and gives the new ids", async () => {
    const { client } = await start();
    const outdated = vi.fn();
    client.on("outdated", outdated);
    const { insertedIds } = await client.transaction({
      insert: [
        { typeName, geometry: at(8), properties: { name: "New", people: 1 } },
        { typeName, id: "mine", geometry: null, properties: { name: "Mine" } },
      ],
      update: [
        { typeName, id: "1", properties: { people: 5 } },
        { typeName, id: "2", geometry: at(9) },
      ],
      delete: [{ typeName, id: "3" }],
    });
    expect(insertedIds).toEqual([expect.any(String), "mine"]);
    const { features: all } = await client.getFeature({ typeName });
    const byId = new Map(all.map((feature) => [feature.id, feature]));
    expect(byId.size).toBe(6);
    expect(byId.has("3")).toBe(false);
    expect(byId.get("1")).toEqual({
      ...town(1),
      id: "1",
      properties: { name: "Town 1", people: 5 },
    });
    expect(byId.get("2")).toMatchObject({ geometry: at(9), properties: { people: 998 } });
    expect(byId.get(insertedIds[0] ?? "")).toMatchObject({ geometry: at(8) });
    expect(outdated.mock.calls.every(([area]) => area.layer === typeName)).toBe(true);
    expect(outdated).toHaveBeenCalled();
  });

  it("deletes before it inserts, so that an id can be used again", async () => {
    const { client } = await start();
    const { insertedIds } = await client.transaction({
      insert: [{ typeName, id: "1", geometry: at(7), properties: { name: "Other" } }],
      delete: [{ typeName, id: "1" }],
    });
    expect(insertedIds).toEqual(["1"]);
    const { features: found } = await client.getFeature({ typeName, ids: ["1"] });
    expect(found[0]).toMatchObject({
      geometry: at(7),
      properties: { name: "Other", people: null },
    });
  });

  it("takes features as getFeature gives them", async () => {
    const { client } = await start();
    const { features: found } = await client.getFeature({ typeName });
    await client.transaction({ delete: found.map(({ id }) => ({ typeName, id })) });
    expect(await client.countFeatures({ typeName })).toBe(0);
    await client.transaction({ insert: found.map((feature) => ({ typeName, ...feature })) });
    expect((await client.getFeature({ typeName })).features).toEqual(found);
  });

  it("changes nothing when one of the changes is refused", async () => {
    const { client } = await start();
    const outdated = vi.fn();
    client.on("outdated", outdated);
    const before = await client.getFeature({ typeName });
    const refused = (update: object, code: string) =>
      expect(
        client.transaction({
          insert: [{ typeName, geometry: null, properties: {} }],
          update: [{ typeName, id: "2", ...update }],
          delete: [{ typeName, id: "1" }],
        }),
      ).rejects.toMatchObject({ code, layer: typeName });
    await refused({ id: "nobody" }, "FeatureNotFound");
    await refused({ properties: { people: "many" } }, "InvalidFeature");
    await refused({ properties: { size: 1 } }, "InvalidFeature");
    expect(await client.getFeature({ typeName })).toEqual(before);
    expect(outdated).not.toHaveBeenCalled();
  });

  it("is refused for features that can only be read, and can be empty", async () => {
    const { worker, client } = await start();
    await client.addLayers(await worker.addPlugin({ url: urlOf("group") }));
    await expect(
      client.transaction({ delete: [{ typeName: "inner", id: "1" }] }),
    ).rejects.toMatchObject({ code: "NotEditable" });
    expect(await client.transaction({})).toEqual({ insertedIds: [] });
  });
});

it("WFS and WMS have the same features of one plugin", async () => {
  const { worker, client, plugin } = await start();
  const maps = await worker.addProtocol(wms());
  const layers = await maps.addLayers(plugin);
  const { answers } = await layers.getFeatureInfo({
    layers: ["towns"],
    crs: "EPSG:4326",
    bbox: [0, 0, 6, 6],
    width: 60,
    height: 60,
    i: 30,
    j: 30,
    infoFormat: "application/geo+json",
  });
  const { features: found } = await client.getFeature({ typeName: "towns", ids: ["3"] });
  expect(answers[0]?.content.features).toEqual(found);
});
