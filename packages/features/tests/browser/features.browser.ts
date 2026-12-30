import { type AreaInCrs, MapWorker, type PluginHandle } from "@map-worker/core";
import type { EditAnswer, FeatureEdit, Protocol, ProtocolLink } from "@map-worker/core/protocol";
import {
  type FeatureData,
  type FeatureLayer,
  features,
  type FeaturesContract,
} from "@map-worker/features";
import { wms, type WmsClient, type WmsLayers } from "@map-worker/wms";
import { wmts } from "@map-worker/wmts";
import { tileGrid } from "@wmts-ts/grid";
import { describe, expect, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR = [0, 0, 0, 0];
/** Meters in web mercator for one degree of longitude. */
const DEGREE = 20037508.342789244 / 180;

/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 440_000, -10_637_318 - 440_000, 2e6 + 440_000, -10_637_318 + 440_000],
} as const;
interface Started {
  readonly worker: MapWorker;
  readonly client: WmsClient;
  readonly plugin: PluginHandle<FeaturesContract>;
  readonly layers: WmsLayers<FeaturesContract>;
}

async function start(...layers: readonly FeatureLayer[]): Promise<Started> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugin = await worker.use(features({ url, layers }));
  const client = await worker.addProtocol(wms());
  return { worker, client, plugin, layers: await client.addLayers(plugin) };
}

/** A map from 2 degrees west to 2 degrees east, with 10 pixels for each. */
const map = (...layers: string[]) =>
  ({
    layers,
    crs: "EPSG:3857",
    bbox: [-2 * DEGREE, -2 * DEGREE, 2 * DEGREE, 2 * DEGREE],
    width: 40,
    height: 40,
  }) as const;

async function pixels(image: ImageBitmap): Promise<(x: number, y: number) => readonly number[]> {
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (context === null) throw new Error("no context");
  context.drawImage(image, 0, 0);
  return (x, y) => [...context.getImageData(x, y, 1, 1).data];
}

const draw = async (client: WmsClient, ...layers: string[]) =>
  pixels((await client.getMap(map(...layers))).image);

const ring = (west: number, south: number, east: number, north: number) => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const box = (id: string, ...at: readonly [number, number, number, number]) => ({
  type: "Feature" as const,
  id,
  geometry: { type: "Polygon", coordinates: [ring(...at)] },
  properties: { name: id },
});
const collection = <T>(...all: readonly T[]) => ({
  type: "FeatureCollection" as const,
  features: all,
});
const flat = { fill: "#f00", stroke: "none" };

interface Editor {
  readonly link: ProtocolLink;
  readonly send: (...edits: readonly FeatureEdit[]) => Promise<EditAnswer>;
}

const wrong = (data: FeatureData | string) => expect(start({ name: "bad", data })).rejects;

/** Gives edits to the core, until there is WFS. */
const editing: Protocol<Editor> = {
  url: new URL("./plugins/editing.ts", here).href,
  connect: (link) => ({
    link,
    // The server always answers so.
    send: async (...edits) => (await link.request(edits)) as EditAnswer,
  }),
};

describe("the layers of the plugin", () => {
  it("are drawn where their features are, with holes", async () => {
    const donut = {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [ring(-1, -1, 1, 1), ring(-0.5, -0.5, 0.5, 0.5)] },
      properties: null,
    };
    const { client } = await start({ name: "zones", data: collection(donut), style: flat });
    const at = await draw(client, "zones");
    expect(at(12, 12)).toEqual(RED);
    expect(at(27, 27)).toEqual(RED);
    expect(at(20, 20)).toEqual(CLEAR);
    expect(at(5, 5)).toEqual(CLEAR);
  });

  it("are drawn and found in the systems of the application", async () => {
    const worker = new MapWorker();
    onTestFinished(() => worker.close());
    const projections = new URL("./plugins/projections.ts", here).href;
    const data = collection(box("a", -1, -1, 1, 1));
    const layers = [{ name: "zones", data, style: flat }];
    const client = await worker.addProtocol(wms());
    await client.addLayers(await worker.use(features({ url, layers, projections })));
    const view = { ...map("zones"), ...ARCTIC };
    const at = await pixels((await client.getMap(view)).image);
    expect(at(20, 20)).toEqual(RED);
    expect(at(3, 3)).toEqual(CLEAR);
    const click = async (i: number, j: number) =>
      client.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    expect((await click(20, 20)).answers[0]?.content).toMatchObject({ features: [{ id: "a" }] });
    expect((await click(3, 3)).answers).toEqual([]);
  });

  it("go on past 180 degrees, on both sides, and are found there", async () => {
    const fiji = box("fiji", -180, -1, -178, 1);
    const russia = box("russia", 178, -1, 180, 1);
    const { client } = await start({
      name: "zones",
      data: collection(fiji, russia),
      style: { fill: "#ff000080", stroke: "none" },
    });
    for (const middle of [180, -180, 540]) {
      const bbox = [(middle - 4) * DEGREE, -2 * DEGREE, (middle + 4) * DEGREE, 2 * DEGREE] as const;
      const view = { ...map("zones"), bbox, width: 80 };
      const at = await pixels((await client.getMap(view)).image);
      expect([at(10, 20), at(70, 20)]).toEqual([CLEAR, CLEAR]);
      for (const x of [25, 55]) {
        // Drawn twice, it would be darker.
        expect(at(x, 20)[3]).toBe(128);
      }
      const click = async (i: number) => {
        const infoFormat = "application/geo+json";
        const { answers } = await client.getFeatureInfo({ ...view, i, j: 20, infoFormat });
        return answers.flatMap(({ content }) =>
          (content as FeaturesContract["info"][typeof infoFormat]).features.map(({ id }) => id),
        );
      };
      expect([await click(25), await click(55), await click(5)]).toEqual([
        ["russia"],
        ["fiji"],
        [],
      ]);
    }
  });

  it("are drawn on other maps of mercator, once over 180 degrees", async () => {
    const worker = new MapWorker();
    onTestFinished(() => worker.close());
    const projections = new URL("./plugins/mercators.ts", here).href;
    const data = collection(
      box("russia", 178, 59.5, 180, 60.5),
      box("alaska", -180, 59.5, -178, 60.5),
    );
    const layers = [{ name: "zones", data, style: { fill: "#ff000080", stroke: "none" } }];
    const client = await worker.addProtocol(wms());
    await client.addLayers(await worker.use(features({ url, layers, projections })));
    // 60 degrees north, which is 37 kilometers further north on the sphere of web mercator.
    const north = 8_362_698;
    for (const [crs, middle] of [
      ["EPSG:3395", 180 * DEGREE],
      ["EPSG:3395", -180 * DEGREE],
      ["EPSG:3832", 30 * DEGREE],
    ] as const) {
      const [x, y] = [4 * DEGREE, 2 * DEGREE];
      const bbox = [middle - x, north - y, middle + x, north + y] as const;
      const view = { ...map("zones"), crs, bbox, width: 80 };
      const at = await pixels((await client.getMap(view)).image);
      expect([at(10, 20), at(70, 20)]).toEqual([CLEAR, CLEAR]);
      // Those 37 kilometers are more than three pixels.
      expect([at(25, 8), at(25, 32)]).toEqual([CLEAR, CLEAR]);
      expect([at(25, 12)[3], at(25, 28)[3]]).toEqual([128, 128]);
      expect([at(25, 20)[3], at(55, 20)[3]]).toEqual([128, 128]);
      const click = async (i: number) => {
        const infoFormat = "application/geo+json";
        const { answers } = await client.getFeatureInfo({ ...view, i, j: 20, infoFormat });
        return answers.map(({ content }) => content);
      };
      expect(await click(25)).toMatchObject([{ features: [{ id: "russia" }] }]);
      expect(await click(55)).toMatchObject([{ features: [{ id: "alaska" }] }]);
    }
  });

  it("say their systems in the capabilities, and WMTS has a grid for each", async () => {
    const worker = new MapWorker();
    onTestFinished(() => worker.close());
    const projections = new URL("./plugins/projections.ts", here).href;
    const data = collection(box("a", -10, -10, 10, 10));
    const layers = [{ name: "zones", data, style: flat }];
    const plugin = await worker.use(features({ url, layers, projections }));
    const crs = ["EPSG:3857", "EPSG:4326", "CRS:84", "EPSG:900913", "EPSG:102100", "EPSG:5041"];

    const maps = await worker.addProtocol(wms());
    await maps.addLayers(plugin);
    const { Capability } = await maps.getCapabilities();
    expect(Capability.Layer?.Layer?.[0]?.CRS).toEqual(crs);
    for (const name of ["CRS:84", "EPSG:4326"]) {
      // West is on the left for both, whatever the order is in a URL.
      const view = { ...map("zones"), crs: name, bbox: [0, -40, 80, 40] } as const;
      const at = await pixels((await maps.getMap(view)).image);
      expect([at(2, 20), at(20, 20)]).toEqual([RED, CLEAR]);
    }

    const grids = crs.map((name) => {
      const half = name === "EPSG:4326" || name === "CRS:84" ? 180 : 20_037_508;
      const origin = name === "EPSG:5041" ? 2e6 : 0;
      const [low, high] = [origin - half, origin + half];
      return tileGrid({
        id: name,
        crs: name,
        bounds: [low, low, high, high],
        tileSize: [256, 256],
        levels: 2,
      });
    });
    const tiles = await worker.addProtocol(wmts());
    await tiles.addLayers(plugin, { grids });
    const { Contents } = await tiles.getCapabilities();
    const [layer] = Contents?.DatasetDescriptionSummary ?? [];
    expect(layer).toMatchObject({
      TileMatrixSetLink: crs.map((name) => ({ TileMatrixSet: name })),
    });
    // The equator at Greenwich is below the pole there, and in the middle of all others.
    const tile = { layer: "zones", grid: "EPSG:5041", level: "0", column: 0, row: 0 };
    const at = await pixels(await tiles.getTile(tile));
    expect([at(128, 209), at(128, 128)]).toEqual([RED, CLEAR]);
  });

  it("have north at the top, and stretch as web mercator does", async () => {
    const north = box("n", -1, 60, 1, 61);
    const { client } = await start({ name: "zones", data: collection(north), style: flat });
    const y = 8_399_737.89; // 60 degrees north
    const { image } = await client.getMap({
      ...map("zones"),
      bbox: [-2 * DEGREE, y - 2 * DEGREE, 2 * DEGREE, y + 2 * DEGREE],
    });
    const at = await pixels(image);
    // One degree is about two there.
    expect(at(20, 18)).toEqual(RED);
    expect(at(20, 2)).toEqual(RED);
    expect(at(20, 22)).toEqual(CLEAR);
  });

  it("can be drawn in degrees", async () => {
    const { client } = await start({
      name: "zones",
      data: collection(box("a", 0, 0, 1, 1)),
      style: flat,
    });
    const { image } = await client.getMap({
      ...map("zones"),
      crs: "EPSG:4326",
      bbox: [-2, -2, 2, 2],
    });
    const at = await pixels(image);
    expect(at(25, 15)).toEqual(RED);
    expect(at(15, 25)).toEqual(CLEAR);
  });

  it("draw points and lines, also from just outside of the box, and larger on a sharp screen", async () => {
    const data = collection(
      { geometry: { type: "Point", coordinates: [2.2, 0] }, properties: {} },
      {
        geometry: {
          type: "LineString",
          coordinates: [
            [-2, 1],
            [2, 1],
          ],
        },
        properties: {},
      },
    );
    const style = { fill: "#f00", stroke: "#00f", strokeWidth: 4, pointRadius: 6 };
    const { client } = await start({ name: "marks", data, style: { ...style } });
    const at = await draw(client, "marks");
    expect(at(39, 20)).toEqual(RED);
    expect(at(33, 20)).toEqual(CLEAR);
    expect(at(10, 10)).toEqual(BLUE);
    expect(at(10, 14)).toEqual(CLEAR);
    const sharp = await pixels((await client.getMap({ ...map("marks"), pixelRatio: 3 })).image);
    expect(sharp(10, 14)).toEqual(BLUE);
  });

  it("load their data in the worker, relative to the page", async () => {
    const { layers } = await start({ name: "towns", data: "/fake-files/towns.geojson" });
    const { answers } = await layers.getFeatureInfo({
      ...map("towns"),
      infoFormat: "application/geo+json",
      i: 20,
      j: 20,
    });
    expect(answers[0]?.content.features).toEqual([
      {
        type: "Feature",
        id: "1",
        geometry: { type: "Point", coordinates: [0, 0] },
        properties: { name: "Null" },
      },
    ]);
  });

  it("say what is wrong with their data", async () => {
    await wrong("/fake-files/missing.geojson").toMatchObject({ code: "PluginNotLoaded" });
    await wrong(
      collection({ id: "g", geometry: { type: "GeometryCollection" }, properties: {} }),
    ).toMatchObject({ code: "InvalidFeature", message: expect.stringContaining('"g"') });
    await wrong(collection(box("a", 0, 0, 1, 1), box("a", 0, 0, 1, 1))).toMatchObject({
      code: "InvalidFeature",
    });
  });
});

describe("a click", () => {
  const ask = { ...map("zones"), infoFormat: "application/geo+json", i: 25, j: 15 } as const;

  it("finds the features under it, the topmost first", async () => {
    const data = collection(box("low", 0, 0, 1, 1), box("high", 0, 0, 1, 1), box("x", 1, 1, 2, 2));
    const { layers } = await start({ name: "zones", data });
    const found = async (more: object) =>
      (await layers.getFeatureInfo({ ...ask, ...more })).answers.flatMap(({ content }) =>
        content.features.map(({ id }) => id),
      );
    expect(await found({ featureCount: 9 })).toEqual(["high", "low"]);
    expect(await found({})).toEqual(["high"]);
    expect(await found({ i: 2 })).toEqual([]);
  });

  it("finds a thin line that is a little off", async () => {
    const line = {
      geometry: {
        type: "LineString",
        coordinates: [
          [-2, 0.45],
          [2, 0.45],
        ],
      },
      properties: {},
    };
    const { layers } = await start({ name: "zones", data: collection(line) });
    const found = async (j: number) => (await layers.getFeatureInfo({ ...ask, j })).answers.length;
    expect(await found(13)).toBe(1);
    expect(await found(25)).toBe(0);
  });
});

describe("an edit", () => {
  it("is seen in the next image, and only that area is outdated", async () => {
    const { worker, client, plugin } = await start({
      name: "zones",
      data: collection(box("a", -1, -1, 0, 0)),
      style: flat,
    });
    const edit = await worker.addProtocol(editing);
    await edit.link.addLayers(plugin);
    const outdated = vi.fn();
    client.on("outdated", outdated);
    expect((await draw(client, "zones"))(15, 25)).toEqual(RED);
    await edit.send({
      type: "update",
      layer: "zones",
      id: "a",
      geometry: { type: "Polygon", coordinates: [ring(0, 0, 1, 1)] },
    });
    const after = await draw(client, "zones");
    expect(after(15, 25)).toEqual(CLEAR);
    expect(after(25, 15)).toEqual(RED);
    const areas = [{ crs: "EPSG:3857", bbox: expect.any(Array) }];
    expect(outdated.mock.calls.map(([area]) => area)).toEqual([
      { layer: "zones", areas },
      { layer: "zones", areas },
    ]);
    // The box of the feature, and some pixels more. One has a tenth of a degree here.
    const [west, , east] = outdated.mock.calls[1]?.[0].areas[0].bbox ?? [];
    expect(west / DEGREE).toBeLessThan(-0.5);
    expect(west / DEGREE).toBeGreaterThan(-1);
    expect(east / DEGREE).toBeGreaterThan(1.5);
    expect(east / DEGREE).toBeLessThan(2);
  });

  it("is seen past 180 degrees too", async () => {
    const { worker, client, plugin } = await start({
      name: "zones",
      data: collection(box("a", -179, -1, -178, 1)),
      style: flat,
    });
    const edit = await worker.addProtocol(editing);
    await edit.link.addLayers(plugin);
    const outdated = vi.fn();
    client.on("outdated", outdated);
    const bbox = [178 * DEGREE, -2 * DEGREE, 182 * DEGREE, 2 * DEGREE] as const;
    const east = async () =>
      (await pixels((await client.getMap({ ...map("zones"), bbox })).image))(35, 20);
    // At 181.5 degrees.
    expect(await east()).toEqual(RED);
    await edit.send({ type: "delete", layer: "zones", id: "a" });
    expect(await east()).toEqual(CLEAR);
    // Where it is, and once more around the world.
    const areas = [1, 2].map(() => ({ crs: "EPSG:3857", bbox: expect.any(Array) }));
    expect(outdated).toHaveBeenCalledExactlyOnceWith({ layer: "zones", areas });
  });

  it("is seen on each map that was drawn, and only that area is outdated there", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    const worker = new MapWorker();
    onTestFinished(() => worker.close());
    const data = collection(box("a", -1, -1, 1, 1));
    const layers = [{ name: "zones", data, style: flat }];
    const plugin = await worker.use(features({ url, layers, projections }));
    const client = await worker.addProtocol(wms());
    await client.addLayers(plugin);
    const edit = await worker.addProtocol(editing);
    await edit.link.addLayers(plugin);
    const outdated = vi.fn();
    client.on("outdated", outdated);
    const middles = async () =>
      Promise.all(
        [map("zones"), { ...map("zones"), ...ARCTIC }].map(async (view) =>
          (await pixels((await client.getMap(view)).image))(20, 20),
        ),
      );
    expect(await middles()).toEqual([RED, RED]);
    await edit.send({ type: "delete", layer: "zones", id: "a" });
    expect(await middles()).toEqual([CLEAR, CLEAR]);
    expect(outdated).toHaveBeenCalledOnce();
    const areas: readonly AreaInCrs[] = outdated.mock.calls[0]?.[0].areas;
    expect(areas.map(({ crs }) => crs)).toEqual(["EPSG:3857", "EPSG:5041"]);
    // Two degrees around the place, with some pixels more, and not the whole map.
    const [west = 0, south = 0, east = 0, north = 0] = areas[1]?.bbox ?? [];
    expect((west + east) / 2 / 2e6).toBeCloseTo(1, 1);
    expect((south + north) / 2 / -10_637_318).toBeCloseTo(1, 1);
    for (const size of [east - west, north - south]) {
      expect(size).toBeGreaterThan(400_000);
      expect(size).toBeLessThan(900_000);
    }
  });

  it("also draws the images beside it again, into which a point reaches", async () => {
    const town = { id: "t", geometry: { type: "Point", coordinates: [-0.1, 0] }, properties: {} };
    const style = { fill: "#f00", stroke: "none", pointRadius: 8 };
    const { worker, client, plugin } = await start({
      name: "towns",
      data: collection(town),
      style,
    });
    const edit = await worker.addProtocol(editing);
    await edit.link.addLayers(plugin);
    const east = async () => {
      const bbox = [0, -2 * DEGREE, 4 * DEGREE, 2 * DEGREE] as const;
      return (await pixels((await client.getMap({ ...map("towns"), bbox })).image))(2, 20);
    };
    expect(await east()).toEqual(RED);
    await edit.send({ type: "delete", layer: "towns", id: "t" });
    expect(await east()).toEqual(CLEAR);
  });
});
