import { MapWorker } from "@map-worker/core";
import type { FeatureGeometry } from "@map-worker/core/protocol";
import { type FeatureLayer, features } from "@map-worker/features";
import { wfs, type WfsClient } from "@map-worker/wfs";
import { type LegendPart, wms, type WmsClient } from "@map-worker/wms";
import { describe, expect, it, onTestFinished } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;

const RED = "255,0,0,255";
const BLUE = "0,0,255,255";
const CLEAR = "0,0,0,0";

const point: FeatureGeometry = { type: "Point", coordinates: [0, 0] };
const line: FeatureGeometry = {
  type: "LineString",
  coordinates: [
    [0, 0],
    [1, 1],
  ],
};
const polygon: FeatureGeometry = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};
const dataOf = (...geometries: readonly (FeatureGeometry | null)[]) =>
  ({
    type: "FeatureCollection",
    features: geometries.map((geometry, people) => ({ geometry, properties: { people } })),
  }) as const;
const style = { fill: "#f00", stroke: "#00f", strokeWidth: 2 };
/** The features from `dataOf` with this place or a later one. */
const from = (value: number) => ({ op: ">=", field: "people", value }) as const;

interface Started {
  readonly client: WmsClient;
  readonly editor: WfsClient;
}

async function start(layer: Partial<FeatureLayer>): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugin = await worker.use(
    features({ url, layers: [{ name: "towns", title: "All towns", style, ...layer }] }),
  );
  const client = await worker.addProtocol(wms());
  await client.addLayers(plugin);
  const editor = await worker.addProtocol(wfs());
  await editor.addLayers(plugin);
  return { client, editor };
}

const legendOf = async (client: WmsClient, more: object = {}): Promise<readonly LegendPart[]> =>
  (await client.getLegendGraphic({ layer: "towns", output: "entries", ...more })).entries;

const titles = (entries: readonly LegendPart[]) => entries.map(({ title }) => title);

/** The colors of some pixels of the first symbol. */
function colors(
  entries: readonly LegendPart[],
  ...at: readonly (readonly [x: number, y: number])[]
): readonly string[] {
  const image = entries[0]?.image;
  if (image === undefined) throw new Error("no entry");
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(image, 0, 0);
  return at.map(([x, y]) => context.getImageData(x, y, 1, 1).data.join(","));
}

describe("the legend of a layer", () => {
  it("is its style with its title, when it has no rules", async () => {
    const { client } = await start({ data: dataOf(polygon) });
    const entries = await legendOf(client);
    expect(titles(entries)).toEqual(["All towns"]);
    expect([entries[0]?.image.width, entries[0]?.image.height]).toEqual([20, 20]);
  });

  it("has a box for polygons, a line for lines and a circle for points", async () => {
    const middle = [10, 10] as const;
    const inside = [5, 10] as const;
    const corner = [4, 4] as const;
    const ask = async (geometry: FeatureGeometry | null) =>
      colors(
        await legendOf((await start({ data: dataOf(geometry) })).client),
        middle,
        inside,
        corner,
      );
    expect(await ask(polygon)).toEqual([RED, RED, RED]);
    expect(await ask(line)).toEqual([BLUE, BLUE, CLEAR]);
    // The radius is 5, so the outline is where the circle ends.
    expect(await ask(point)).toEqual([RED, BLUE, CLEAR]);
    // Without a geometry to go by, it is a box.
    expect(await ask(null)).toEqual([RED, RED, RED]);
  });

  it("follows the features when they are edited", async () => {
    const { client, editor } = await start({ data: dataOf(line) });
    expect(colors(await legendOf(client), [10, 5])).toEqual([CLEAR]);
    await editor.transaction({
      update: [{ typeName: "towns", id: "1", geometry: polygon }],
    });
    expect(colors(await legendOf(client), [10, 5])).toEqual([RED]);
  });

  it("has an outline that is all in the symbol, at every size", async () => {
    const wide = { ...style, strokeWidth: 4 };
    const { client } = await start({ data: dataOf(polygon), style: wide });
    const one = await legendOf(client);
    expect(colors(one, [0, 10], [2, 10], [10, 10], [17, 10], [19, 10])).toEqual([
      CLEAR,
      BLUE,
      RED,
      BLUE,
      CLEAR,
    ]);
    const two = await legendOf(client, { pixelRatio: 2 });
    expect(colors(two, [0, 20], [5, 20], [20, 20], [35, 20], [39, 20])).toEqual([
      CLEAR,
      BLUE,
      RED,
      BLUE,
      CLEAR,
    ]);
  });
});

describe("the legend of a layer with rules", () => {
  it("has an entry for each rule, in their order, with their titles", async () => {
    const { client } = await start({
      data: dataOf(polygon, line),
      rules: [
        { title: "Large", filter: from(1), style: { stroke: "#f00" } },
        { filter: from(0) },
        { title: "The rest" },
      ],
    });
    const entries = await legendOf(client);
    expect(titles(entries)).toEqual(["Large", undefined, "The rest"]);
    // Only the line fits the first rule.
    expect(colors(entries, [10, 10], [10, 5])).toEqual([RED, CLEAR]);
  });

  it("only has those of the scale that is asked for", async () => {
    const { client } = await start({
      data: dataOf(point),
      rules: [
        { title: "Near", maxScaleDenominator: 10_000 },
        { title: "Far", minScaleDenominator: 10_000, maxScaleDenominator: 50_000 },
      ],
    });
    expect(titles(await legendOf(client))).toEqual(["Near", "Far"]);
    expect(titles(await legendOf(client, { scale: 9000 }))).toEqual(["Near"]);
    expect(titles(await legendOf(client, { scale: 10_000 }))).toEqual(["Far"]);
    expect(titles(await legendOf(client, { scale: 50_000 }))).toEqual([]);
  });

  it("does not say the same twice, nor what nobody can see", async () => {
    const { client } = await start({
      data: dataOf(point),
      rules: [
        { title: "Town", filter: from(1), maxScaleDenominator: 10_000 },
        { title: "Town", minScaleDenominator: 10_000 },
        { title: "Village" },
        { title: "Hidden", style: { fill: "none", stroke: "none" } },
        { title: "Town", style: { fill: "#0f0" } },
      ],
    });
    expect(titles(await legendOf(client))).toEqual(["Town", "Village", "Town"]);
  });
});
