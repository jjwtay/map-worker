import { MapWorker, type PluginHandle } from "@map-worker/core";
import type { FeatureGeometry } from "@map-worker/core/protocol";
import {
  deleteSavedFeatures,
  type FeatureLayer,
  type FeatureRule,
  features,
  type FeaturesContract,
} from "@map-worker/features";
import { wfs, type WfsClient } from "@map-worker/wfs";
import { type GetMapOptions, wms, type WmsClient, type WmsLayers } from "@map-worker/wms";
import { describe, expect, it, onTestFinished } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;

/** Meters in web mercator for one degree of longitude. */
const DEGREE = 20037508.342789244 / 180;
/** The denominator of the scale of `map`: 10 pixels of 0.28 mm for each degree. */
const SCALE = DEGREE / 10 / 0.00028;
const RED = "255,0,0,255";
const BLUE = "0,0,255,255";
const CLEAR = "0,0,0,0";

const point = (x: number, y = 0): FeatureGeometry => ({ type: "Point", coordinates: [x, y] });
const town = (id: string, x: number, people: number | null) => ({
  id,
  geometry: point(x),
  properties: { people },
});
/** At the pixels 10, 20 and 30. */
const data = {
  type: "FeatureCollection",
  features: [town("small", -1, 100), town("large", 0, 9000), town("unknown", 1, null)],
} as const;
const many: FeatureRule["filter"] = { op: ">", field: "people", value: 1000 };
const style = { fill: "#f00", stroke: "none", pointRadius: 3 };
const blue = { fill: "#00f" };

interface Started {
  readonly client: WmsClient;
  readonly layers: WmsLayers<FeaturesContract>;
  readonly plugin: PluginHandle<FeaturesContract>;
  readonly wfs: WfsClient;
}

async function start(
  rules: readonly FeatureRule[],
  more: Partial<FeatureLayer> = {},
  persist?: string,
): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const layers = [{ name: "towns", data, style, rules, ...more }];
  const plugin = await worker.use(
    features({ url, layers, ...(persist !== undefined && { persist }) }),
  );
  const client = await worker.addProtocol(wms());
  const editor = await worker.addProtocol(wfs());
  await editor.addLayers(plugin);
  return { client, layers: await client.addLayers(plugin), plugin, wfs: editor };
}

const map = {
  layers: ["towns"],
  crs: "EPSG:3857",
  bbox: [-2 * DEGREE, -2 * DEGREE, 2 * DEGREE, 2 * DEGREE],
  width: 40,
  height: 40,
} as const;

/** The colors of the three towns, or at other pixels. */
async function colors(
  client: WmsClient,
  more: Partial<Omit<GetMapOptions, "format">> = {},
  at: readonly (readonly [number, number])[] = [
    [0.25, 0.5],
    [0.5, 0.5],
    [0.75, 0.5],
  ],
): Promise<readonly string[]> {
  const { image } = await client.getMap({ ...map, ...more });
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(image, 0, 0);
  return at.map(([x, y]) =>
    context.getImageData(x * image.width, y * image.height, 1, 1).data.join(","),
  );
}

describe("the rules of a layer", () => {
  it("draw a feature with the first one that fits, and not at all without one", async () => {
    const { client } = await start([{ filter: many, style: blue }, { filter: many }]);
    expect(await colors(client)).toEqual([CLEAR, BLUE, CLEAR]);
    const rest = await start([{ filter: many, style: blue }, {}]);
    expect(await colors(rest.client)).toEqual([RED, BLUE, RED]);
    const none = await start([]);
    expect(await colors(none.client)).toEqual([CLEAR, CLEAR, CLEAR]);
  });

  it("keep the order of the features, whatever their rule", async () => {
    const over = { ...data, features: [town("a", 0, 9000), town("b", 0, 1)] };
    const { client } = await start([{ filter: many, style: blue }, {}], { data: over });
    expect((await colors(client))[1]).toBe(RED);
  });

  it("are for a range of scales, whatever the CRS and the screen", async () => {
    const { client } = await start([
      { filter: many, style: blue, minScaleDenominator: SCALE * 0.9 },
      { maxScaleDenominator: SCALE * 0.9 },
    ]);
    const far = [CLEAR, BLUE, CLEAR];
    const near = [RED, RED, RED];
    const twice = { width: 80, height: 80 };
    const degrees = { crs: "EPSG:4326", bbox: [-2, -2, 2, 2] } as const;
    expect(await colors(client)).toEqual(far);
    expect(await colors(client, twice)).toEqual(near);
    expect(await colors(client, { ...twice, pixelRatio: 2 })).toEqual(far);
    expect(await colors(client, degrees)).toEqual(far);
    expect(await colors(client, { ...degrees, ...twice })).toEqual(near);
  });

  it("begin at the lower limit, and end before the upper one", async () => {
    const { client } = await start([
      { maxScaleDenominator: SCALE },
      { minScaleDenominator: SCALE, style: blue },
    ]);
    expect(await colors(client)).toEqual([BLUE, BLUE, BLUE]);
    const upTo = await start([
      { maxScaleDenominator: SCALE * 2, style: blue },
      { minScaleDenominator: SCALE * 2 },
    ]);
    expect(await colors(upTo.client)).toEqual([BLUE, BLUE, BLUE]);
  });

  it("are the same for all tiles of a zoom, also when it is just the limit", async () => {
    // So far in, and away from the equator, that the sizes of tiles differ by rounding.
    const size = (360 * DEGREE) / 2 ** 18;
    const limit = size / 256 / 0.00028;
    const tiles = Array.from({ length: 24 }, (_, index) => {
      const [west, south] = [-180 * DEGREE + (100 + index * 151) * size, (37 + index * 7) * size];
      return [west, south, west + size, south + size] as const;
    });
    const scales = tiles.map(
      ([west, south, east, north]) => Math.max(east - west, north - south) / 256 / 0.00028,
    );
    expect(scales.some((scale) => scale < limit)).toBe(true);
    // One area over all of the tiles.
    const all = {
      type: "Polygon",
      coordinates: [
        [
          [-180, -1],
          [-170, -1],
          [-170, 1],
          [-180, 1],
          [-180, -1],
        ],
      ],
    };
    const { client } = await start(
      [{ minScaleDenominator: limit, style: blue }, { maxScaleDenominator: limit }],
      { data: { type: "FeatureCollection", features: [{ geometry: all, properties: {} }] } },
    );
    const found = await Promise.all(
      tiles.map(async (bbox) => colors(client, { bbox, width: 256, height: 256 }, [[0.5, 0.5]])),
    );
    expect(found.flat()).toEqual(tiles.map(() => BLUE));
  });

  it("decide what a click finds, and how far from it", async () => {
    const { layers } = await start([
      { filter: many, style: { pointRadius: 8 }, minScaleDenominator: SCALE * 0.9 },
      { maxScaleDenominator: SCALE * 0.9 },
    ]);
    const found = async (more: object) => {
      const { answers } = await layers.getFeatureInfo({
        ...map,
        infoFormat: "application/geo+json",
        i: 7,
        j: 20,
        ...more,
      });
      return answers.flatMap(({ content }) => content.features.map(({ id }) => id));
    };
    expect(await found({})).toEqual([]);
    expect(await found({ i: 27 })).toEqual(["large"]);
    expect(await found({ width: 80, height: 80, i: 20, j: 40 })).toEqual(["small"]);
  });

  it("follow an edit of a property, and do not hide anything from WFS", async () => {
    const { client, wfs: editor } = await start([{ filter: many }]);
    expect(await colors(client)).toEqual([CLEAR, RED, CLEAR]);
    expect(await editor.countFeatures({ typeName: "towns" })).toBe(3);
    await editor.transaction({
      update: [
        { typeName: "towns", id: "small", properties: { people: 5000 } },
        { typeName: "towns", id: "large", properties: { people: 5 } },
      ],
    });
    expect(await colors(client)).toEqual([RED, CLEAR, CLEAR]);
  });

  it("can be for what is in an area, or near a place", async () => {
    const near = { op: "dwithin", geometry: point(-1), meters: 50_000 } as const;
    const { client, wfs: editor } = await start([{ filter: near, style: blue }]);
    expect(await colors(client)).toEqual([BLUE, CLEAR, CLEAR]);
    const line = {
      type: "LineString",
      coordinates: [
        [-0.5, 0],
        [2, 0],
      ],
    } as const;
    const { features: found } = await editor.getFeature({
      typeName: "towns",
      filter: { op: "intersects", geometry: line },
    });
    expect(found.map(({ id }) => id)).toEqual(["large", "unknown"]);
  });

  it("make an edit reach as far as the largest of them", async () => {
    const { client, wfs: editor } = await start([{ filter: many, style: { pointRadius: 15 } }]);
    // The town in the middle reaches into the image to the east of it.
    const bbox = [DEGREE, -2 * DEGREE, 5 * DEGREE, 2 * DEGREE] as const;
    const east = async () => colors(client, { bbox }, [[0.05, 0.5]]);
    expect(await east()).toEqual([RED]);
    await editor.transaction({ delete: [{ typeName: "towns", id: "large" }] });
    expect(await east()).toEqual([CLEAR]);
  });

  it("say at the start what is wrong with them, and which one it is", async () => {
    const message = expect.stringMatching(/rule 2 .*"towns"/u);
    const field = { op: "=", field: "peple", value: 1 } as const;
    const inside = { op: "not", filter: { op: "and", filters: [field] } } as const;
    const spatial = { op: "intersects", geometry: point(Number.NaN) } as const;
    for (const filter of [
      field,
      inside,
      spatial,
      { op: "=", field: "people", value: "many" } as const,
    ]) {
      await expect(start([{}, { filter }])).rejects.toMatchObject({
        code: "InvalidFilter",
        message,
      });
    }
    const limits = { minScaleDenominator: 10, maxScaleDenominator: 10 };
    await expect(start([{}, limits])).rejects.toMatchObject({ code: "PluginNotLoaded", message });
  });

  it("do not keep what is saved from others when they are wrong", async () => {
    const persist = `rules-${Date.now()}`;
    onTestFinished(() => deleteSavedFeatures(persist));
    const bad = { filter: { op: "isNull", field: "peple" } } as const;
    await expect(start([bad], {}, persist)).rejects.toMatchObject({ code: "InvalidFilter" });
    const { client } = await start([{}], {}, persist);
    expect(await colors(client)).toEqual([RED, RED, RED]);
  });
});

describe("the styles of a layer", () => {
  const styles = [
    { name: "plain", title: "All in blue", style: blue },
    { name: "large", rules: [{ title: "Large", filter: many, style: blue }] },
  ] as const;

  it("are drawn when they are asked for, and leave the default one as it is", async () => {
    const { client } = await start([{ filter: many }], { styles });
    expect(await colors(client)).toEqual([CLEAR, RED, CLEAR]);
    // It has no rules, so those of the layer are not used.
    expect(await colors(client, { styles: ["plain"] })).toEqual([BLUE, BLUE, BLUE]);
    expect(await colors(client, { styles: ["large"] })).toEqual([CLEAR, BLUE, CLEAR]);
    await expect(colors(client, { styles: ["other"] })).rejects.toMatchObject({
      code: "StyleNotDefined",
    });
  });

  it("are in the capabilities, with a title", async () => {
    const { client } = await start([], { styles });
    const { Capability } = await client.getCapabilities();
    const found = JSON.stringify(Capability.Layer);
    expect(found).toContain('"Name":"plain","Title":"All in blue"');
    expect(found).toContain('"Name":"large","Title":"large"');
  });

  it("each have a legend and what is found by a click", async () => {
    const { client } = await start([{ title: "Default" }], { styles });
    const titles = async (named?: string) => {
      const { entries } = await client.getLegendGraphic({
        layer: "towns",
        output: "entries",
        ...(named !== undefined && { style: named }),
      });
      return entries.map(({ title }) => title);
    };
    expect(await titles()).toEqual(["Default"]);
    expect(await titles("large")).toEqual(["Large"]);
    expect(await titles("plain")).toEqual(["towns"]);
    const click = async (named: string) => {
      const { answers } = await client.getFeatureInfo({
        ...map,
        styles: [named],
        i: 10,
        j: 20,
        infoFormat: "application/geo+json",
      });
      return answers.length;
    };
    expect(await click("plain")).toBe(1);
    expect(await click("large")).toBe(0);
  });

  it("have different names, and rules that are possible", async () => {
    const twice = [{ name: "a" }, { name: "a" }];
    await expect(start([], { styles: twice })).rejects.toThrow(
      'The layer "towns" has two styles "a"',
    );
    await expect(start([], { styles: [{ name: "" }] })).rejects.toThrow(
      'A style of the layer "towns" has no name',
    );
    const wrong = [{ name: "a", rules: [{ filter: { op: "=", field: "x", value: 1 } as const }] }];
    await expect(start([], { styles: wrong })).rejects.toThrow(
      'The rule 1 of the style "a" of the layer "towns" is wrong: there is no field "x"',
    );
  });

  it("can be replaced while the layer is on the map", async () => {
    const { client, plugin } = await start([], { styles });
    expect(await colors(client, { styles: ["plain"] })).toEqual([BLUE, BLUE, BLUE]);
    const outdated: unknown[] = [];
    client.on("outdated", (area) => outdated.push(area));
    const next = [{ name: "plain", rules: [{ title: "Many", filter: many }] }, { name: "new" }];
    await plugin.request({ type: "styles", layer: "towns", styles: next });
    expect(await colors(client, { styles: ["plain"] })).toEqual([CLEAR, RED, CLEAR]);
    expect(await colors(client, { styles: ["new"] })).toEqual([RED, RED, RED]);
    await expect(colors(client, { styles: ["large"] })).rejects.toMatchObject({
      code: "StyleNotDefined",
    });
    expect(outdated).not.toEqual([]);
    const { entries } = await client.getLegendGraphic({
      layer: "towns",
      style: "plain",
      output: "entries",
    });
    expect(entries.map(({ title }) => title)).toEqual(["Many"]);
  });

  it("are those of the last request, when several come at once", async () => {
    const { client, plugin } = await start([], { styles });
    const slow = Array.from({ length: 50 }, () => ({ filter: many }));
    await Promise.all([
      plugin.request({ type: "styles", layer: "towns", styles: [{ name: "a", rules: slow }] }),
      plugin.request({ type: "styles", layer: "towns", styles: [{ name: "a", style: blue }] }),
    ]);
    expect(await colors(client, { styles: ["a"] })).toEqual([BLUE, BLUE, BLUE]);
  });

  it("stay as they are when the new ones are wrong", async () => {
    const { client, plugin } = await start([], { styles });
    const filter = { op: "=", field: "x", value: 1 } as const;
    const wrong = [{ name: "plain", rules: [{ filter }] }];
    await expect(plugin.request({ type: "styles", layer: "towns", styles: wrong })).rejects.toThrow(
      'The rule 1 of the style "plain" of the layer "towns" is wrong',
    );
    expect(await colors(client, { styles: ["plain"] })).toEqual([BLUE, BLUE, BLUE]);
    await expect(
      plugin.request({ type: "styles", layer: "other", styles: [] }),
    ).rejects.toMatchObject({ code: "LayerNotDefined" });
  });
});
