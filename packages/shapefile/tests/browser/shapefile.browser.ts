import { type BoundingBox, MapWorker } from "@map-worker/core";
import {
  shapefile,
  type ShapefileContract,
  type ShapefileData,
  type ShapefileLayer,
  type ShapefileLayerDetails,
  type ShapefileOptions,
  type ShapefileStatus,
} from "@map-worker/shapefile";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { type RecordInput, wktOfEpsg, writeShapefile } from "@shapefile-ts/parser";
import { zipSync } from "fflate";
import { LARGE_COUNT, largeRecords } from "../large-records.ts";
import { polar, projected, sinusoidal } from "../projections.ts";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;
const DEGREE = 20037508.342789244 / 180;
const NEAR: BoundingBox = [-10, -10, 10, 10];
const RED = [255, 0, 0, 255];
const NOTHING = [0, 0, 0, 0];
/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 2_200_000, -10_637_318 - 2_200_000, 2e6 + 2_200_000, -10_637_318 + 2_200_000],
} as const;
type Found = ShapefileContract["info"]["application/geo+json"];
const style = { fill: "#f00", stroke: "none" } as const;

async function start(layers: readonly ShapefileLayer[] = [], more: Partial<ShapefileOptions> = {}) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugin = await worker.use(shapefile({ url, layers, ...more }));
  const maps = await worker.addProtocol(wms());
  await maps.addLayers(plugin);
  const settled = async (layer = "test") => {
    let status: ShapefileStatus = { type: "loading", bytes: 0 };
    await vi.waitFor(
      async () => {
        status = await plugin.request({ type: "status", layer });
        expect(status.type).not.toBe("loading");
      },
      { timeout: 10_000 },
    );
    return status;
  };
  const load = async (
    data: ShapefileData["data"],
    others: Partial<ShapefileLayerDetails> = {},
  ): Promise<ShapefileStatus> => {
    const layer = { name: "test", style, data, ...others };
    await plugin.request({ type: "load", layers: [layer] });
    return settled(layer.name);
  };
  const view = { crs: "EPSG:4326", bbox: NEAR, width: 100, height: 100 } as const;
  const pixels = async (map: Partial<{ crs: string; bbox: BoundingBox }> = {}, name = "test") => {
    const { image } = await maps.getMap({ layers: [name], ...view, ...map });
    const context = new OffscreenCanvas(100, 100).getContext("2d");
    context?.drawImage(image, 0, 0);
    return (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
  };
  const click = async (i: number, j: number, featureCount = 9, other: object = {}) => {
    const infoFormat = "application/geo+json" as const;
    const { answers } = await maps.getFeatureInfo({
      layers: ["test"],
      ...view,
      ...other,
      i,
      j,
      infoFormat,
      featureCount,
    });
    return answers.flatMap(({ content }) => (content as Found).features);
  };
  return { plugin, maps, settled, load, pixels, click };
}

/** A filter for the shapes with a name. */
const is = (value: string) => ({ op: "=", field: "NAME", value }) as const;

/** A square around `x` and `y`, clockwise as the outside of a polygon is. */
function square(x: number, y: number, half: number): readonly number[] {
  const [west, south, east, north] = [x - half, y - half, x + half, y + half];
  return [west, south, west, north, east, north, east, south, west, south];
}
function area(NAME: string, ...rings: readonly (readonly number[])[]): RecordInput {
  const parts = rings.map((_, i) => rings.slice(0, i).flat().length / 2);
  const positions = Float64Array.from(rings.flat());
  return {
    shape: { type: "polygon", positions, parts: Uint32Array.from(parts) },
    attributes: { NAME, SIZE: rings.length, BUILT: "2026-12-28", OPEN: true },
  };
}
function zipOf(records: readonly RecordInput[], prj?: string): Blob {
  const { files } = writeShapefile({ records, ...(prj !== undefined && { prj }) });
  const named = Object.entries(files).map(([end, bytes]) => [`data/areas.${end}`, bytes]);
  return new Blob([zipSync(Object.fromEntries(named)).slice()]);
}
/** Reversed, a ring is a hole. */
const hole = (x: number, y: number, half: number): readonly number[] => {
  const [west, south, east, north] = [x - half, y - half, x + half, y + half];
  return [west, south, east, south, east, north, west, north, west, south];
};

/** A ring with bays and capes of every size, as that of a continent. */
function coastOf(count: number): readonly number[] {
  const ring = Array.from({ length: count }, (_, i) => {
    const angle = (-2 * Math.PI * i) / count;
    const waves = [3, 7, 19, 53, 149, 401, 1103].map((n, k) => Math.sin(n * angle + k) / n);
    const radius = 20 + 6 * waves.reduce((sum, wave) => sum + wave, 0);
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
  return [...ring, ring[0] ?? []].flat();
}
/** Small islands around it, many of them on the same pixel from far away. */
const islandsOf = (count: number): readonly (readonly number[])[] =>
  Array.from({ length: count }, (_, i) =>
    square(30 + 3 * Math.sin(i * 12.9898), 3 * Math.cos(i * 78.233), 0.004 + (i % 50) / 5000),
  );

/** The pixels of an image that has all positions of some polygons. */
function wholeImage(
  polygons: readonly (readonly (readonly number[])[])[],
  [west, , east, north]: BoundingBox,
  look: { readonly fill: string; readonly stroke: string; readonly strokeWidth: number },
): Uint8ClampedArray {
  const context = new OffscreenCanvas(200, 200).getContext("2d");
  if (context === null) {
    throw new Error("no canvas");
  }
  const scale = 200 / (east - west);
  Object.assign(context, { lineJoin: "round", lineCap: "round", lineWidth: look.strokeWidth });
  Object.assign(context, { fillStyle: look.fill, strokeStyle: look.stroke });
  for (const rings of polygons) {
    context.beginPath();
    for (const ring of rings) {
      for (let at = 0; at < ring.length; at += 2) {
        const [x, y] = [((ring[at] ?? 0) - west) * scale, (north - (ring[at + 1] ?? 0)) * scale];
        if (at === 0) {
          context.moveTo(x, y);
        } else {
          context.lineTo(x, y);
        }
      }
      context.closePath();
    }
    context.fill("evenodd");
    context.stroke();
  }
  return context.getImageData(0, 0, 200, 200).data;
}

/** How many pixels are clearly not the same. */
function differences(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let count = 0;
  for (let at = 0; at < b.length; at += 4) {
    const most = Math.max(
      ...[0, 1, 2, 3].map((k) => Math.abs((a[at + k] ?? 0) - (b[at + k] ?? 0))),
    );
    count += most > 80 ? 1 : 0;
  }
  return count;
}

describe("the shapefile plugin", () => {
  it("draws a zip with its holes, and says what is at a pixel", async () => {
    const { load, pixels, click } = await start();
    const status = await load(
      zipOf([area("ring", square(0, 0, 8), hole(0, 0, 2)), area("top", square(6, 6, 1))]),
    );
    expect(status).toMatchObject({
      type: "loaded",
      features: 2,
      problems: 0,
      bbox: [-8, -8, 8, 8],
    });
    expect(status).toMatchObject({ warnings: [] });
    const at = await pixels();
    expect(at(20, 50)).toEqual(RED);
    expect(at(50, 50)).toEqual(NOTHING);
    expect(at(2, 50)).toEqual(NOTHING);

    expect(await click(50, 50)).toEqual([]);
    const top = {
      type: "Feature",
      id: "2",
      geometry: null,
      properties: { NAME: "top", SIZE: 1, BUILT: "2026-12-28", OPEN: true },
    };
    expect(await click(80, 20, 1)).toEqual([top]);
    expect(await click(80, 20)).toEqual([top, expect.objectContaining({ id: "1" })]);
  });

  it("draws the same in web mercator, and files that are in it", async () => {
    const mercator = { crs: "EPSG:3857", bbox: NEAR.map((one) => one * DEGREE) as never };
    const { load, pixels } = await start();
    await load(zipOf([area("a", square(5, 0, 2))]));
    const inMeters = square(5, 0, 2).map((one) => one * DEGREE);
    const status = await load(zipOf([area("a", inMeters)], wktOfEpsg(3857)), { name: "meters" });
    expect(status).toMatchObject({ type: "loaded" });
    for (const name of ["test", "meters"]) {
      const at = await pixels(mercator, name);
      expect([at(75, 50), at(62, 50), at(50, 50)]).toEqual([RED, NOTHING, NOTHING]);
      expect((await pixels({}, name))(75, 50)).toEqual(RED);
    }
  });

  it("loads the files beside a .shp, whose URL can be relative to the page", async () => {
    const data = "/fake-shapefiles/towns.shp";
    const { settled, pixels, click, plugin } = await start([{ name: "test", data, style }]);
    expect(await settled()).toMatchObject({ type: "loaded", features: 1, bbox: [0, 0, 0, 0] });
    expect((await pixels())(50, 50)).toEqual(RED);
    expect((await click(50, 50))[0]?.properties).toEqual({ NAME: "Null" });
    await expect(
      plugin.request({ type: "load", layers: [{ name: "relative", data }] }),
    ).rejects.toThrow(/complete/);
  });

  it("draws a large file in parts, the same as when all of it is there", async () => {
    const { settled, maps, load, plugin } = await start([
      { name: "test", data: "/fake-shapefiles/large.shp", style },
    ]);
    expect(await settled()).toMatchObject({ type: "loaded", features: LARGE_COUNT, warnings: [] });
    const { files } = writeShapefile({ records: largeRecords() });
    await load(new Blob([new Uint8Array(files.shp ?? [])]), { name: "whole" });
    const pixelsOf = async (layer: string, bbox: BoundingBox) => {
      const size = { width: 100, height: 100 };
      const { image } = await maps.getMap({ layers: [layer], crs: "EPSG:4326", bbox, ...size });
      const context = new OffscreenCanvas(100, 100).getContext("2d");
      context?.drawImage(image, 0, 0);
      return context?.getImageData(0, 0, 100, 100).data;
    };
    const tiles: BoundingBox[] = [0, 1, 2, 3].map((i) => [i, 0, i + 1, 1]);
    const parts = await Promise.all(tiles.map(async (bbox) => pixelsOf("test", bbox)));
    const all = await Promise.all(tiles.map(async (bbox) => pixelsOf("whole", bbox)));
    expect(parts).toEqual(all);
    expect(new Set(parts[0]).size).toBeGreaterThan(1);
    const status = await plugin.request({ type: "status", layer: "test" });
    expect(status.type === "loaded" && status.read).toBeLessThan((files.shp?.length ?? 0) / 2);
  });

  it("gives its records to WFS, those of the first file with levels", async () => {
    const levels = [
      {
        data: zipOf([area("near", square(0, 0, 1)), area("beside", square(5, 5, 1))]),
        maxScaleDenominator: 10_000,
      },
      { data: zipOf([area("far", square(0, 0, 5))]) },
    ];
    const worker = new MapWorker();
    onTestFinished(() => worker.close());
    const plugin = await worker.use(shapefile({ url, layers: [{ name: "test", levels }] }));
    const features = await worker.addProtocol(wfs());
    await features.addLayers(plugin);
    // The question waits for the file, which the map has not needed yet.
    const { features: found } = await features.getFeature({ typeName: "test", bbox: [4, 4, 6, 6] });
    expect(found).toMatchObject([
      {
        type: "Feature",
        id: "2",
        geometry: { type: "Polygon" },
        properties: { NAME: "beside", BUILT: "2026-12-28", OPEN: true },
      },
    ]);
    expect(await features.countFeatures({ typeName: "test" })).toBe(2);
    await vi.waitFor(async () => {
      expect(await features.getFeatureTypes()).toMatchObject([
        {
          name: "test",
          editable: false,
          filters: expect.arrayContaining(["=", "like", "and"]),
          fields: [
            { name: "NAME", type: "string" },
            { name: "SIZE", type: "integer" },
            { name: "BUILT", type: "date" },
            { name: "OPEN", type: "boolean" },
          ],
          bounds: expect.any(Array),
        },
      ]);
    });
    const typeName = "test";
    const filter = { op: "=", field: "NAME", value: "beside" } as const;
    expect(await features.getFeature({ typeName, filter })).toMatchObject({
      features: [{ id: "2" }],
    });
    expect(await features.countFeatures({ typeName, filter })).toBe(1);
    const spatial = {
      op: "intersects",
      geometry: { type: "Point", coordinates: [5, 5] },
    } as const;
    for (const wrong of [spatial, { ...filter, field: "OTHER" }]) {
      await expect(features.getFeature({ typeName, filter: wrong })).rejects.toMatchObject({
        code: "InvalidFilter",
      });
    }
  });

  it("draws by its rules, and has a legend of them", async () => {
    const data = zipOf([
      area("a", square(-5, 0, 2)),
      area("b", square(5, 0, 2)),
      area("c", square(0, 7, 2)),
    ]);
    const rules = [
      { title: "A", filter: { op: "=", field: "NAME", value: "a" }, style: { fill: "#00f" } },
      {
        title: "B, near",
        filter: { op: "=", field: "NAME", value: "b" },
        maxScaleDenominator: 100_000_000,
      },
    ] as const;
    const { settled, pixels, click, maps } = await start([{ name: "test", style, rules, data }]);
    expect(await settled()).toMatchObject({ type: "loaded" });
    const near = await pixels();
    expect(near(25, 50)).toEqual([0, 0, 255, 255]);
    expect(near(75, 50)).toEqual(RED);
    expect(near(50, 15)).toEqual(NOTHING);
    expect(await click(75, 50)).toMatchObject([{ id: "2" }]);
    expect(await click(50, 15)).toEqual([]);
    const far = await pixels({ bbox: [-20, -20, 20, 20] });
    expect(far(37, 50)).toEqual([0, 0, 255, 255]);
    expect(far(62, 50)).toEqual(NOTHING);
    const legend = async (scale?: number) => {
      const { entries } = await maps.getLegendGraphic({
        layer: "test",
        output: "entries",
        ...(scale !== undefined && { scale }),
      });
      return entries.map(({ title }) => title);
    };
    expect(await legend()).toEqual(["A", "B, near"]);
    expect(await legend(200_000_000)).toEqual(["A"]);
  });

  it("has other styles with rules of their own, for which the file is not read again", async () => {
    const data = zipOf([area("A", square(-5, 0, 2)), area("B", square(5, 0, 2))]);
    const styles = [
      {
        name: "colors",
        title: "In colors",
        rules: [
          { title: "Is A", filter: is("A"), style: { fill: "#0f0" } },
          { title: "Is B", filter: is("B"), style: { fill: "#00f" } },
        ],
      },
    ];
    const { load, maps } = await start();
    const status = await load(data, { rules: [{ filter: is("A") }], styles });
    const seen = async (named: string) => {
      const { image } = await maps.getMap({
        layers: ["test"],
        styles: [named],
        crs: "EPSG:4326",
        bbox: NEAR,
        width: 100,
        height: 100,
      });
      const context = new OffscreenCanvas(100, 100).getContext("2d");
      context?.drawImage(image, 0, 0);
      return [25, 75].map((x) => [...(context?.getImageData(x, 50, 1, 1).data ?? [])]);
    };
    expect(await seen("")).toEqual([RED, NOTHING]);
    expect(await seen("colors")).toEqual([
      [0, 255, 0, 255],
      [0, 0, 255, 255],
    ]);
    const { entries } = await maps.getLegendGraphic({
      layer: "test",
      style: "colors",
      output: "entries",
    });
    expect(entries.map(({ title }) => title)).toEqual(["Is A", "Is B"]);
    expect(status.type).toBe("loaded");
  });

  it("gets other styles while it is on the map, or keeps those that it had", async () => {
    const { plugin, maps, settled } = await start([
      {
        name: "test",
        style,
        data: zipOf([area("A", square(-5, 0, 2)), area("B", square(5, 0, 2))]),
        styles: [{ name: "one", rules: [{ filter: is("A") }] }],
      },
    ]);
    const seen = async (named: string) => {
      const { image } = await maps.getMap({
        layers: ["test"],
        styles: [named],
        crs: "EPSG:4326",
        bbox: NEAR,
        width: 100,
        height: 100,
      });
      const context = new OffscreenCanvas(100, 100).getContext("2d");
      context?.drawImage(image, 0, 0);
      return [25, 75].map((x) => [...(context?.getImageData(x, 50, 1, 1).data ?? [])]);
    };
    // It is still loading, so this waits.
    const rules = [{ filter: is("B"), style: { fill: "#00f" } }];
    await plugin.request({ type: "styles", layer: "test", styles: [{ name: "two", rules }] });
    expect(await settled()).toMatchObject({ type: "loaded" });
    expect(await seen("two")).toEqual([NOTHING, [0, 0, 255, 255]]);
    await expect(seen("one")).rejects.toMatchObject({ code: "StyleNotDefined" });
    const styles = [
      { name: "two", rules: [{ filter: { op: "=", field: "X", value: 1 } }] },
    ] as const;
    await expect(plugin.request({ type: "styles", layer: "test", styles })).rejects.toThrow(
      'there is no field "X"',
    );
    // The last one counts.
    await Promise.all([
      plugin.request({ type: "styles", layer: "test", styles: [{ name: "two", rules }] }),
      plugin.request({ type: "styles", layer: "test", styles: [{ name: "three" }] }),
    ]);
    expect(await seen("three")).toEqual([RED, RED]);
    expect(await seen("")).toEqual([RED, RED]);
  });

  it("fails with a style whose rule is wrong", async () => {
    const { load } = await start();
    const filter = { op: "=", field: "NONE", value: 1 } as const;
    const styles = [{ name: "a", rules: [{ filter }] }];
    expect(await load(zipOf([area("A", square(0, 0, 5))]), { styles })).toMatchObject({
      type: "failed",
      message: expect.stringContaining('The rule 1 of the style "a" of the layer "test" is wrong'),
    });
  });

  it("has a legend with a line for lines, also while it is loading", async () => {
    const record: RecordInput = {
      shape: {
        type: "polyline",
        positions: Float64Array.of(0, 0, 1, 1),
        parts: Uint32Array.of(0),
      },
    };
    const layer = {
      name: "test",
      title: "Lines",
      style: { stroke: "#f00", strokeWidth: 4 },
      levels: [{ data: zipOf([record]), maxScaleDenominator: 1_000_000 }],
    };
    const { maps } = await start([layer]);
    const { entries } = await maps.getLegendGraphic({ layer: "test", output: "entries" });
    expect(entries.map(({ title }) => title)).toEqual(["Lines"]);
    const [entry] = entries;
    const context = new OffscreenCanvas(100, 100).getContext("2d");
    if (entry !== undefined) {
      context?.drawImage(entry.image, 0, 0);
    }
    const { width = 0, height = 0 } = entry?.image ?? {};
    const at = (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
    expect(at(Math.floor(width / 2), Math.floor(height / 2))).toEqual(RED);
    expect(at(Math.floor(width / 2), 0)).toEqual(NOTHING);
    // Nothing is drawn from further away.
    const beyond = { layer: "test", output: "entries", scale: 2_000_000 } as const;
    expect((await maps.getLegendGraphic(beyond)).entries).toEqual([]);
  });

  it("draws files in other systems with the function of the application", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    const { load, pixels, click } = await start([], { projections });
    const { x, y } = sinusoidal.project({ lng: 100, lat: 60 });
    const file = zipOf([area("north", square(x, y, 1))], projected("Sinusoidal"));
    expect(await load(file)).toMatchObject({ type: "loaded", warnings: [] });
    const bbox: BoundingBox = [90, 50, 110, 70];
    expect((await pixels({ bbox }))(50, 50)).toEqual(RED);
    // This is 1.3 degrees beside the middle. A degree of the file is two on the map there.
    expect((await pixels({ bbox }))(56, 50)).toEqual(RED);
    expect((await pixels({ bbox }))(50, 58)).toEqual(NOTHING);
    // Around the pole, and with an island at 180 degrees.
    const land = Array.from({ length: 73 }, (_, i) => {
      const at = polar.project({ lng: -5 * i, lat: -70 });
      return [at.x, at.y];
    }).flat();
    const island = square(0, -30, 2);
    const south = zipOf([area("land", land), area("island", island)], projected("Polar"));
    expect(await load(south, { name: "south" })).toMatchObject({ type: "loaded" });
    const whole = await pixels({ bbox: [-180, -90, 180, 90] }, "south");
    for (const column of [0, 25, 50, 75, 99]) {
      expect(whole(column, 95)).toEqual(RED);
      expect(whole(column, 80)).toEqual(NOTHING);
    }
    expect(whole(0, 83)).toEqual(RED);
    expect(whole(99, 83)).toEqual(RED);
    expect(whole(50, 83)).toEqual(NOTHING);
    const other = zipOf([area("other", square(0, 0, 1))], projected("Bonne"));
    expect(await load(other, { name: "other" })).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/Bonne/),
    });
    expect(await click(50, 50)).toEqual([]);
  });

  it("draws what lies past 180 degrees, on both sides", async () => {
    const { load, pixels, click } = await start();
    await load(zipOf([area("a", square(-178, 0, 1)), area("b", square(178, 0, 1))]));
    // From 175 to 185 degrees, and from there to the other side.
    for (const west of [175, -185]) {
      const bbox: BoundingBox = [west, -5, west + 10, 5];
      const at = await pixels({ bbox });
      expect([at(30, 50), at(70, 50)]).toEqual([RED, RED]);
      expect([at(5, 50), at(50, 50), at(95, 50)]).toEqual([NOTHING, NOTHING, NOTHING]);
      expect(await click(30, 50, 9, { bbox })).toMatchObject([{ properties: { NAME: "b" } }]);
      expect(await click(70, 50, 9, { bbox })).toMatchObject([{ properties: { NAME: "a" } }]);
    }
  });

  it("draws and finds in the systems of the application", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    const { load, pixels, maps } = await start([], { projections });
    await load(zipOf([area("a", square(0, 0, 5))]));
    const at = await pixels(ARCTIC);
    expect(at(50, 50)).toEqual(RED);
    expect(at(5, 5)).toEqual(NOTHING);
    const view = { layers: ["test"], ...ARCTIC, width: 100, height: 100 };
    const click = async (i: number, j: number) =>
      maps.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    expect((await click(50, 50)).answers[0]?.content).toMatchObject({
      features: [{ properties: { NAME: "a" } }],
    });
    expect((await click(5, 5)).answers).toEqual([]);
  });

  it("says when the module for other systems is not there", async () => {
    await expect(start([], { projections: "/nowhere.js" })).rejects.toThrow();
  });

  it("has a file for each scale, and nothing beyond the last one", async () => {
    const levels = [
      { data: zipOf([area("near", square(0, 0, 1))]), maxScaleDenominator: 10_000_000 },
      { data: zipOf([area("far", square(0, 0, 5))]), maxScaleDenominator: 200_000_000 },
    ];
    const { settled, pixels, click, plugin, maps } = await start([{ name: "test", style, levels }]);
    expect(await settled()).toMatchObject({ bbox: [-5, -5, 5, 5] });
    // 20 degrees on 100 pixels are about 1:80,000,000.
    expect((await pixels())(30, 50)).toEqual(RED);
    expect(await click(50, 50)).toEqual([
      { type: "Feature", geometry: null, properties: expect.objectContaining({ NAME: "far" }) },
    ]);
    // The nearer one is loaded when it is needed. Until then, the other one is there.
    const bbox: BoundingBox = [0.9, -0.1, 1.1, 0.1];
    expect((await pixels({ bbox }))(25, 50)).toEqual(RED);
    await vi.waitFor(async () => expect((await pixels({ bbox }))(75, 50)).toEqual(NOTHING));
    expect((await pixels({ bbox }))(25, 50)).toEqual(RED);
    const infoFormat = "application/geo+json" as const;
    const { answers } = await maps.getFeatureInfo({
      layers: ["test"],
      crs: "EPSG:4326",
      bbox,
      width: 100,
      height: 100,
      i: 25,
      j: 50,
      infoFormat,
    });
    expect(answers[0]?.content).toMatchObject({
      features: [{ id: "1", properties: { NAME: "near" } }],
    });
    expect((await pixels({ bbox: [-90, -90, 90, 90] }))(50, 50)).toEqual(NOTHING);
    await expect(
      plugin.request({
        type: "load",
        layers: [{ name: "wrong", levels: levels.toReversed() }],
      }),
    ).rejects.toThrow(/not in order/);
  });

  it("draws the map again once a file is there, and tells how it goes", async () => {
    const { plugin, maps, pixels } = await start();
    const events: ShapefileContract["events"][] = [];
    plugin.on("message", (event) => void events.push(event));
    const onOutdated = vi.fn();
    maps.on("outdated", onOutdated);
    await plugin.request({
      type: "load",
      layers: [{ name: "test", title: "Areas", data: zipOf([area("a", square(0, 0, 5))]), style }],
    });
    expect(JSON.stringify(await maps.getCapabilities())).toContain('"Areas"');
    await vi.waitFor(() => expect(events.at(-1)?.status.type).toBe("loaded"));
    expect(events.at(-1)?.layer).toBe("test");
    expect(onOutdated).toHaveBeenCalled();
    expect((await pixels())(50, 50)).toEqual(RED);
  });

  it("leaves out deleted rows, and draws a .shp without a table", async () => {
    const { files } = writeShapefile({
      records: [area("a", square(-5, 0, 2)), area("b", square(5, 0, 2))],
    });
    const dbf = new Uint8Array(files.dbf);
    dbf[new DataView(dbf.buffer).getUint16(8, true)] = 0x2a;
    const shp = new Uint8Array(files.shp ?? []);
    const { load, pixels, click } = await start();
    const list = [new File([shp], "areas.shp"), new File([dbf], "areas.dbf")];
    expect(await load(list)).toMatchObject({ type: "loaded", features: 1, problems: 0 });
    const at = await pixels();
    expect([at(25, 50), at(75, 50)]).toEqual([NOTHING, RED]);
    expect((await click(75, 50))[0]).toMatchObject({ id: "2", properties: { NAME: "b" } });

    const alone = await load(new Blob([shp]), { name: "alone" });
    expect(alone).toMatchObject({ type: "loaded", features: 2, problems: 0 });
    expect((await pixels({}, "alone"))(25, 50)).toEqual(RED);
  });

  it("fails with the reason, and other layers stay", async () => {
    const { load, pixels, plugin } = await start();
    const polygons = [area("a", square(0, 0, 5))];
    await load(zipOf(polygons));
    expect(await load(zipOf(polygons, wktOfEpsg(32632)), { name: "utm" })).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/UTM/),
      features: 0,
    });
    expect((await pixels({}, "utm"))(50, 50)).toEqual(NOTHING);
    const meters = zipOf([area("a", square(500_000, 5_000_000, 5))]);
    expect(await load(meters, { name: "meters" })).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/no \.prj/),
    });
    expect((await pixels())(50, 50)).toEqual(RED);
    // All of a list are added, or none.
    const layers = ["new", "test"].map((name) => ({ name, data: meters }));
    await expect(plugin.request({ type: "load", layers })).rejects.toMatchObject({
      code: "DuplicateLayer",
      layer: "test",
    });
    await expect(plugin.request({ type: "status", layer: "new" })).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
  });

  it("looks as if every position were drawn, at any scale", async () => {
    const [coast, islands] = [coastOf(60_000), islandsOf(3000)];
    const { load, maps } = await start();
    const { files } = writeShapefile({ records: [area("coast", coast), area("many", ...islands)] });
    const look = { fill: "#08f", stroke: "#024", strokeWidth: 1.5 };
    await load(new Blob([new Uint8Array(files.shp ?? [])]), { style: look });
    for (const half of [40, 9, 1, 0.05]) {
      // The coast goes through the middle of each of these.
      const [x, y] = [coast[0] ?? 0, coast[1] ?? 0];
      const bbox = [x - half, y - half, x + half, y + half] as const;
      const view = { crs: "EPSG:4326", bbox, width: 200, height: 200 };
      const { image } = await maps.getMap({ layers: ["test"], ...view });
      const canvas = new OffscreenCanvas(200, 200).getContext("2d");
      canvas?.drawImage(image, 0, 0);
      const drawn = canvas?.getImageData(0, 0, 200, 200).data ?? new Uint8ClampedArray(0);
      const whole = wholeImage([[coast], islands], bbox, look);
      const different = differences(drawn, whole);
      // Only some pixels along the lines can differ, and there are 40,000.
      expect(different, `${half} degrees`).toBeLessThan(400);
      expect(new Set(whole).size, "it is not empty").toBeGreaterThan(5);
    }
  });

  it("takes a layer away", async () => {
    const { load, plugin, pixels } = await start();
    await load(zipOf([area("a", square(0, 0, 5))]));
    await plugin.request({ type: "remove", layer: "test" });
    await expect(pixels()).rejects.toMatchObject({ code: "LayerNotDefined" });
    await expect(plugin.request({ type: "status", layer: "test" })).rejects.toThrow(/no layer/);
  });

  it("has a limit for the size of the files", async () => {
    const { load } = await start([], { maxBytes: 100 });
    expect(await load(zipOf([area("a", square(0, 0, 5))]))).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/maxBytes/),
    });
  });

  it("has types for what it says", () => {
    expectTypeOf<ShapefileContract["events"]["status"]>().toEqualTypeOf<ShapefileStatus>();
  });
});
