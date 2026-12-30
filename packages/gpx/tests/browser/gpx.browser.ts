import { type BoundingBox, MapWorker } from "@map-worker/core";
import {
  gpx,
  type GpxContract,
  type GpxFile,
  type GpxFileStatus,
  type GpxLayer,
  type GpxOptions,
  type GpxProfile,
} from "@map-worker/gpx";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

import { at, colored, gpxOf, segment, track, waypoint } from "../gpx-xml.ts";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;
const NEAR: BoundingBox = [-10, -10, 10, 10];
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const NOTHING = [0, 0, 0, 0];
type Found = GpxContract["info"]["application/geo+json"];

const fileOf = (id: string, content: string): GpxFile => ({ id, data: new Blob([gpxOf(content)]) });
/** From left to right through the whole image, 2 pixels wide in the 100 of the image. */
const across = (name: string, latitude: number, ...more: readonly string[]): string =>
  track(name, ...more, segment([-20, latitude], [20, latitude]));
/** On a day of May 2026, for a minute. */
const ride = (name: string, latitude: number, day: number): string =>
  track(name, segment([0, latitude, at(day * 86_400, 5)], [1, latitude, at(day * 86_400 + 60, 5)]));
const kind = (value: string) => ({ op: "=", field: "kind", value }) as const;
const style = { stroke: "#f00", fill: "#f00", strokeWidth: 6 } as const;

async function start(
  { isPlain = false, ...layer }: Partial<GpxLayer> & { readonly isPlain?: boolean } = {},
  more: Partial<GpxOptions> = {},
) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const layers = [{ name: "rides", ...(!isPlain && { style }), ...layer }];
  const plugin = await worker.use(gpx({ url, layers, ...more }));
  const [maps, features] = await Promise.all([
    worker.addProtocol(wms()),
    worker.addProtocol(wfs()),
  ]);
  await Promise.all([maps.addLayers(plugin), features.addLayers(plugin)]);
  const settled = async (): Promise<readonly GpxFileStatus[]> => {
    let all: readonly GpxFileStatus[] = [];
    await vi.waitFor(
      async () => {
        all = await plugin.request({ type: "status", layer: "rides" });
        expect(all.some(({ status }) => status.type === "loading")).toBe(false);
      },
      { timeout: 10_000 },
    );
    return all;
  };
  const load = async (...files: readonly GpxFile[]) => {
    await plugin.request({ type: "load", layer: "rides", files });
    return settled();
  };
  const view = { crs: "EPSG:4326", bbox: NEAR, width: 100, height: 100 } as const;
  const pixels = async (map: Partial<{ crs: string; bbox: BoundingBox }> = {}) => {
    const { image } = await maps.getMap({ layers: ["rides"], ...view, ...map });
    const context = new OffscreenCanvas(100, 100).getContext("2d");
    context?.drawImage(image, 0, 0);
    return (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
  };
  const click = async (
    i: number,
    j: number,
    map: Partial<{ crs: string; bbox: BoundingBox }> = {},
  ) => {
    const infoFormat = "application/geo+json" as const;
    const { answers } = await maps.getFeatureInfo({
      layers: ["rides"],
      ...view,
      ...map,
      i,
      j,
      infoFormat,
      featureCount: 9,
    });
    return answers.flatMap(({ content }) => (content as Found).features);
  };
  return { worker, plugin, maps, features, settled, load, pixels, click };
}

describe("the GPX plugin", () => {
  it("draws and finds in the systems of the application", async () => {
    // To the right of the pole, which is in the middle at 2,000,000 and 2,000,000.
    const files = [fileOf("ice", track("Ice", segment([90, 75], [90, 89])))];
    const projections = new URL("./plugins/projections.ts", here).href;
    const { settled, pixels, click } = await start({ files }, { projections });
    await settled();
    const map = { crs: "EPSG:5041", bbox: [1e6, 1e6, 3e6, 3e6] } as const;
    const image = await pixels(map);
    expect(image(80, 50)).toEqual(RED);
    expect([image(20, 50), image(80, 20), image(50, 80)]).toEqual([NOTHING, NOTHING, NOTHING]);
    expect(await click(80, 50, map)).toMatchObject([{ properties: { name: "Ice" } }]);
    expect(await click(20, 50, map)).toEqual([]);
  });

  it("draws the files of a layer, and finds what is clicked", async () => {
    const { settled, load, pixels, click } = await start({
      files: [fileOf("monday", across("Lake", 0))],
    });
    expect(await settled()).toEqual([
      {
        file: "monday",
        status: {
          type: "loaded",
          milliseconds: expect.any(Number),
          features: 1,
          problems: 0,
          bbox: [-20, 0, 20, 0],
        },
      },
    ]);
    const before = await pixels();
    expect(before(50, 50)).toEqual(RED);
    expect(before(50, 20)).toEqual(NOTHING);

    expect(await load(fileOf("tuesday", across("Hill", 6)))).toHaveLength(2);
    const after = await pixels();
    expect(after(50, 50)).toEqual(RED);
    expect(after(50, 20)).toEqual(RED);

    const [found, ...others] = await click(50, 20);
    expect(others).toEqual([]);
    expect(found).toMatchObject({
      id: "tuesday/track/1",
      geometry: null,
      properties: { file: "tuesday", kind: "track", name: "Hill" },
    });
    expect(await click(50, 80)).toEqual([]);
  });

  it("takes a file away, and can load it again", async () => {
    const { plugin, load, pixels, features } = await start();
    const file = fileOf("monday", across("Lake", 0));
    await load(file);
    await expect(load(file)).rejects.toMatchObject({
      code: "PluginFailed",
      message: 'There is a file "monday" already',
      layer: "rides",
    });
    await expect(load(fileOf("a", ""), fileOf("a", ""))).rejects.toThrow(/file "a"/);
    const remove = { type: "remove", layer: "rides", file: "monday" } as const;
    expect(await plugin.request(remove)).toBeUndefined();
    expect((await pixels())(50, 50)).toEqual(NOTHING);
    expect(await features.countFeatures({ typeName: "rides" })).toBe(0);
    expect(await plugin.request({ type: "status", layer: "rides" })).toEqual([]);
    await expect(plugin.request(remove)).rejects.toMatchObject({
      code: "PluginFailed",
      message: 'There is no file "monday"',
      layer: "rides",
    });
    expect(await load(file)).toMatchObject([{ status: { type: "loaded" } }]);
    expect((await pixels())(50, 50)).toEqual(RED);
  });

  it("has the color of the file, unless the layer has a style", async () => {
    const files = [fileOf("a", across("A", 0, colored("0000ff")) + across("B", 6))];
    const plain = await start({ files, isPlain: true });
    await plain.settled();
    const own = await plain.pixels();
    const [r = 0, , b = 0, alpha = 0] = own(50, 50);
    expect(b).toBeGreaterThan(r);
    expect(alpha).toBeGreaterThan(0);
    expect(r).toBe(0);
    // The default of features is another blue.
    expect(own(50, 20)[0]).toBeGreaterThan(0);

    const styled = await start({ files });
    await styled.settled();
    expect((await styled.pixels())(50, 50)).toEqual(RED);
  });

  it("draws with rules about the numbers of a track", async () => {
    const files = [
      fileOf("a", across("long", 0) + track("short", segment([-1, 6], [1, 6])) + waypoint(5, -6)),
    ];
    const { settled, pixels, click } = await start({
      files,
      rules: [
        { filter: { op: ">", field: "distance", value: 1_000_000 }, style: { stroke: "#00f" } },
        { filter: { op: "=", field: "kind", value: "track" } },
      ],
    });
    await settled();
    const image = await pixels();
    expect(image(50, 50)).toEqual(BLUE);
    expect(image(50, 20)).toEqual(RED);
    // No rule fits the waypoint.
    expect(image(75, 80)).toEqual(NOTHING);
    expect(await click(75, 80)).toEqual([]);
  });

  it("says that a rule is wrong before the first image", async () => {
    const rules = [{ filter: { op: "=", field: "length", value: 1 } }] as const;
    await expect(start({ rules })).rejects.toThrow(/rule 1 of the layer "rides" is wrong.*length/);
  });

  it("has waypoints on top of the lines, whatever file comes first", async () => {
    const { settled, click } = await start({
      files: [fileOf("a", waypoint(0, 0, "<name>Hut</name>")), fileOf("b", across("Lake", 0))],
    });
    await settled();
    expect((await click(50, 50)).map(({ properties }) => properties["name"])).toEqual([
      "Hut",
      "Lake",
    ]);
  });

  it("lets WFS find what fits", async () => {
    const { settled, features } = await start({
      files: [fileOf("a", ride("A", 0, 0)), fileOf("b", ride("B", 5, 3) + waypoint(3, 3))],
    });
    await settled();
    const { features: found } = await features.getFeature({
      typeName: "rides",
      filter: { op: ">", field: "start", value: "2026-05-02T00:00:00Z" },
    });
    expect(found).toMatchObject([
      {
        id: "b/track/1",
        geometry: { type: "MultiLineString" },
        properties: { name: "B", duration: 60, start: "2026-05-04T00:00:00.000Z" },
      },
    ]);
    expect(await features.countFeatures({ typeName: "rides", bbox: [2, 2, 4, 4] })).toBe(1);
  });

  it("has a legend of its rules, with a circle for waypoints and lines for others", async () => {
    const { settled, load, maps } = await start({
      rules: [
        { title: "Peaks", filter: { op: "=", field: "sym", value: "Summit" } },
        { title: "Waypoints", filter: kind("waypoint") },
        { title: "Near", filter: kind("track"), maxScaleDenominator: 1000 },
        { title: "Others" },
      ],
    });
    await settled();
    /** The titles, and whether each symbol reaches from the left to the right. */
    const legend = async (scale?: number) => {
      const { entries } = await maps.getLegendGraphic({
        layer: "rides",
        output: "entries",
        width: 40,
        height: 40,
        ...(scale !== undefined && { scale }),
      });
      return entries.map(({ title, image }) => {
        const context = new OffscreenCanvas(40, 40).getContext("2d");
        context?.drawImage(image, 0, 0);
        const alphaAt = (x: number) => context?.getImageData(x, 20, 1, 1).data[3] ?? 0;
        expect(alphaAt(20)).toBeGreaterThan(0);
        return [title, alphaAt(6) > 0 ? "line" : "circle"];
      });
    };
    // Without any file, the filters say it, as far as they can.
    expect(await legend()).toEqual([
      ["Peaks", "line"],
      ["Waypoints", "circle"],
      ["Near", "line"],
      ["Others", "line"],
    ]);
    expect((await legend(100_000)).map(([title]) => title)).toEqual([
      "Peaks",
      "Waypoints",
      "Others",
    ]);
    // Now the file does.
    await load(fileOf("a", waypoint(1, 1, "<sym>Summit</sym>") + across("A", 0)));
    expect(await legend(100_000)).toEqual([
      ["Peaks", "circle"],
      ["Waypoints", "circle"],
      ["Others", "line"],
    ]);
  });

  it("has a legend without rules", async () => {
    const { maps } = await start({ title: "My rides" });
    const { entries } = await maps.getLegendGraphic({ layer: "rides", output: "entries" });
    expect(entries.map(({ title }) => title)).toEqual(["My rides"]);
  });

  it("gives the profile of a track", async () => {
    const files = [fileOf("a", ride("A", 0, 0) + waypoint(3, 3))];
    const { plugin, settled } = await start({ files });
    await settled();
    const ask = async (id: string) =>
      plugin.request({ type: "profile", layer: "rides", id, most: 500 });
    const profile = await ask("a/track/1");
    expectTypeOf(profile).toEqualTypeOf<GpxProfile>();
    expect(profile).toMatchObject({
      positions: 2,
      longitude: Float64Array.of(0, 1),
      elevation: Float32Array.of(5, 5),
    });
    // The worker still has its own.
    expect(await ask("a/track/1")).toEqual(profile);
    await expect(ask("a/waypoint/1")).rejects.toThrow('"a/waypoint/1" has no profile');
    await expect(ask("a/track/2")).rejects.toThrow('"a/track/2" has no profile');
    await plugin.request({ type: "remove", layer: "rides", file: "a" });
    await expect(ask("a/track/1")).rejects.toThrow(/no profile/);
  });

  it("goes on with the others when a file cannot be read", async () => {
    const whole = gpxOf(across("Lake", 0) + across("Hill", 6));
    const statuses = await start({
      files: [
        { id: "kml", data: new Blob(["<kml/>"]) },
        { id: "gone", data: "/not/there.gpx" },
        { id: "cut", data: new Blob([whole.slice(0, -30)]) },
        fileOf("good", across("Lake", 0)),
      ],
    }).then(async ({ settled }) => settled());
    expect(statuses).toMatchObject([
      { file: "kml", status: { type: "failed", message: "This is not a GPX file", features: 0 } },
      { file: "gone", status: { type: "failed" } },
      { file: "cut", status: { type: "failed", message: expect.stringMatching(/cut off/) } },
      { file: "good", status: { type: "loaded" } },
    ]);
  });

  it("unpacks what is compressed", async () => {
    const packed = new Blob([gpxOf(across("Lake", 0))])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    const { load, pixels } = await start();
    await load({ id: "a.gpx.gz", data: await new Response(packed).blob() });
    expect((await pixels())(50, 50)).toEqual(RED);
  });

  it("downloads from other sites with the module of the application", async () => {
    const fetcher = new URL("./plugins/fetcher.ts", here).href;
    const { load, features } = await start({}, { fetcher });
    const statuses = await load(
      { id: "a", data: "https://a.example/there.gpx" },
      { id: "b", data: "https://a.example/gone.gpx" },
    );
    expect(statuses).toMatchObject([
      { status: { type: "loaded", features: 1 } },
      { status: { type: "failed", message: "The fetcher answered with status 404" } },
    ]);
    const { features: found } = await features.getFeature({ typeName: "rides" });
    expect(found[0]?.properties["name"]).toBe("https://a.example/there.gpx");
    await expect(load({ id: "c", data: "there.gpx" })).rejects.toThrow(/not a complete address/);
  });

  it("draws a flight over the Pacific on both sides, and not through the map", async () => {
    const { load, pixels } = await start();
    await load(fileOf("a", track("F", segment([170, 0], [-170, 0]))));
    expect((await pixels({ bbox: [170, -10, 190, 10] }))(20, 50)).toEqual(RED);
    expect((await pixels({ bbox: [-180, -10, -160, 10] }))(20, 50)).toEqual(RED);
    expect((await pixels())(50, 50)).toEqual(NOTHING);
  });

  it("draws a line over 180 degrees once, and past them as well", async () => {
    const half = { stroke: "#ff000080", strokeWidth: 6 };
    const { load, pixels, click } = await start({ style: half });
    await load(fileOf("a", track("F", segment([170, 0], [-170, 0]))));
    for (const west of [170, 175, 181, -190, -181]) {
      const bbox: BoundingBox = [west, -10, west + 20, 10];
      const image = await pixels({ bbox });
      // A place on the line, which goes from 170 to 190 degrees, or from -190 to -170.
      const x = west === 181 ? 20 : west === -190 || west === 170 ? 50 : 30;
      expect(image(x, 50)[3]).toBe(128);
      expect(image(x, 20)).toEqual(NOTHING);
      expect(await click(x, 50, { bbox })).toMatchObject([{ properties: { name: "F" } }]);
    }
  });

  it("loads many files, says how far they are, and draws again", async () => {
    const { plugin, maps, load, pixels } = await start();
    const [events, outdated] = [vi.fn(), vi.fn()];
    plugin.on("message", events);
    maps.on("outdated", outdated);
    const files = Array.from({ length: 60 }, (_, i) => fileOf(`${i}`, across(`${i}`, i / 6 - 5)));
    const statuses = await load(...files);
    expect(statuses.map(({ file }) => file)).toEqual(files.map(({ id }) => id));
    await vi.waitFor(() => {
      const ended = events.mock.calls.filter(([{ status }]) => status.type === "loaded");
      expect(ended).toHaveLength(60);
      expect(ended[0]?.[0]).toMatchObject({ type: "status", layer: "rides", file: "0" });
    });
    await vi.waitFor(() => expect(outdated).toHaveBeenCalled());
    // Not once for each of them.
    expect(outdated.mock.calls.length).toBeLessThan(20);
    expect((await pixels())(50, 50)).toEqual(RED);
  });

  it("has types", () => {
    expectTypeOf<GpxOptions["layers"]>().toEqualTypeOf<readonly GpxLayer[]>();
    expectTypeOf<GpxContract["requests"]["status"]["answer"]>().toEqualTypeOf<
      readonly GpxFileStatus[]
    >();
  });
});
