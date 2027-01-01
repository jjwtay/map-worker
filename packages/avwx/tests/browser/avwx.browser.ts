import { avwx, type AvwxOptions, type AvwxStatus } from "@map-worker/avwx";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;
const NOTHING = [0, 0, 0, 0];

/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 4_400_000, -10_637_318 - 4_400_000, 2e6 + 4_400_000, -10_637_318 + 4_400_000],
} as const;
async function start(more: Partial<AvwxOptions> = { fetcher: plugin("fetcher") }) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const statuses: AvwxStatus[] = [];
  const weather = await worker.use(avwx({ url: plugin("entry"), layers: ["sigmet"], ...more }));
  weather.on("message", (event) => void statuses.push(event.status));
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(weather);
  await features.addLayers(weather);
  const settled = async (layer = "sigmet") => {
    let status: AvwxStatus = { type: "loading" };
    await vi.waitFor(
      async () => {
        status = await weather.request({ type: "status", layer });
        expect(status.type).not.toBe("loading");
      },
      { timeout: 10_000 },
    );
    return status;
  };
  const picture = async (bbox: BoundingBox, size = 200, layer = "sigmet", labels = true) => {
    const map = { layers: [layer], crs: "EPSG:4326", bbox, width: size, height: size, labels };
    const { image } = await maps.getMap(map);
    const context = new OffscreenCanvas(size, size).getContext("2d");
    context?.drawImage(image, 0, 0);
    return context?.getImageData(0, 0, size, size) ?? new ImageData(size, size);
  };
  return { worker, weather, maps, features, statuses, settled, picture };
}

const at = ({ data, width }: ImageData, x: number, y: number): readonly number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

/** Whether any pixel has a color. */
const has = (image: ImageData, color: readonly number[]): boolean =>
  Array.from({ length: image.width * image.height }, (_, index) =>
    at(image, index % image.width, Math.floor(index / image.width)),
  ).some((pixel) => pixel.every((value, channel) => value === color[channel]));

/** How many pixels are nearly white: the edge around the letters of a text. */
function whites({ data }: ImageData): number {
  let count = 0;
  for (let index = 0; index < data.length; index += 4) {
    count += [0, 1, 2, 3].every((channel) => (data[index + channel] ?? 0) > 240) ? 1 : 0;
  }
  return count;
}

describe("SIGMETs", () => {
  it("are drawn with a light filling, an edge and a text", async () => {
    const { settled, picture } = await start();
    expect(await settled()).toMatchObject({ type: "loaded", reports: 4, problems: 0 });
    const image = await picture([-20, -20, 20, 20]);
    // The edge is at 50 and 150.
    expect(at(image, 50, 80)).toEqual([194, 65, 12, 255]);
    const [red, , , alpha = 0] = at(image, 60, 60);
    expect(red).toBeGreaterThan(150);
    expect(alpha).toBeGreaterThan(40);
    expect(alpha).toBeLessThan(60);
    expect(at(image, 20, 20)).toEqual(NOTHING);
    expect(whites(image)).toBeGreaterThan(20);
    // There is no room for a text.
    expect(whites(await picture([-180, -180, 180, 180]))).toBe(0);
  });

  it("are drawn and found in the systems of the application", async () => {
    const { maps, settled } = await start({
      fetcher: plugin("fetcher"),
      projections: plugin("projections"),
    });
    await settled();
    const view = { layers: ["sigmet"], ...ARCTIC, width: 200, height: 200 };
    const { image } = await maps.getMap(view);
    const context = new OffscreenCanvas(200, 200).getContext("2d");
    context?.drawImage(image, 0, 0);
    const drawn = context?.getImageData(0, 0, 200, 200) ?? new ImageData(200, 200);
    expect(at(drawn, 70, 70)[3]).toBeGreaterThan(40);
    expect(at(drawn, 10, 10)).toEqual(NOTHING);
    const click = async (i: number, j: number) =>
      maps.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    expect((await click(70, 70)).answers).toHaveLength(1);
    expect((await click(10, 10)).answers).toEqual([]);
  });

  it("can be without texts, which are there as data with the ids of clicks", async () => {
    const { maps, settled, picture } = await start();
    await settled();
    expect(whites(await picture([-20, -20, 20, 20], 200, "sigmet", false))).toBe(0);
    const size = { width: 200, height: 200 };
    const view = {
      layers: ["sigmet"],
      crs: "EPSG:4326",
      bbox: [-20, -20, 20, 20],
      ...size,
    } as const;
    const { labels } = await maps.getLabels(view);
    expect(labels).toMatchObject([{ layer: "sigmet", color: "#c2410c", chosen: 0 }]);
    const info = { ...view, i: 60, j: 60, infoFormat: "application/geo+json" };
    const [click] = (await maps.getFeatureInfo(info)).answers;
    expect(click?.content).toMatchObject({ features: [{ id: labels[0]?.id }] });
    // There is no room for it.
    const world = { ...view, bbox: [-180, -180, 180, 180] } as const;
    expect((await maps.getLabels(world)).labels).toEqual([]);
  });

  it("have a dotted edge while they are still to begin", async () => {
    const { settled, picture } = await start();
    await settled();
    /** How often the lower edge, which goes from 50 to 150, begins and ends. */
    const changes = async (west: number) => {
      const image = await picture([west, -20, west + 40, 20]);
      const line = Array.from({ length: 80 }, (_, x) => (at(image, 60 + x, 150)[3] ?? 0) > 200);
      return line.filter((isEdge, index) => index > 0 && isEdge !== line[index - 1]).length;
    };
    expect(await changes(-20)).toBe(0);
    expect(await changes(90)).toBeGreaterThan(15);
  });

  it("look the same in the images beside each other", async () => {
    const { settled, picture } = await start();
    await settled();
    const whole = await picture([-20, -20, 20, 20], 200);
    const right = await picture([0, -20, 20, 0], 100);
    let different = 0;
    for (let y = 0; y < 100; y += 1) {
      for (let x = 0; x < 100; x += 1) {
        const [a, b] = [at(whole, x + 100, y + 100), at(right, x, y)];
        different += a.some((value, index) => Math.abs(value - (b[index] ?? 0)) > 40) ? 1 : 0;
      }
    }
    expect(different).toBeLessThan(20);
  });

  it("have no edge at the antimeridian", async () => {
    const { settled, picture } = await start();
    await settled();
    const image = await picture([160, -10, 180, 10]);
    const [, , , inside = 0] = at(image, 150, 40);
    const [, , , seam = 0] = at(image, 199, 40);
    expect(inside).toBeGreaterThan(40);
    expect(Math.abs(seam - inside)).toBeLessThan(10);
    expect(at(image, 100, 40)[3]).toBe(255);
  });

  it("go on past 180 degrees, without an edge there", async () => {
    const { settled, picture } = await start();
    await settled();
    const [near, across] = [await picture([160, -10, 180, 10]), await picture([170, -10, 190, 10])];
    // The left half of the second one is the right half of the first.
    expect(at(across, 50, 40)).toEqual(at(near, 150, 40));
    const [, , , inside = 0] = at(across, 50, 40);
    for (const x of [99, 100, 101, 110]) {
      expect(Math.abs((at(across, x, 40)[3] ?? 0) - inside)).toBeLessThan(10);
    }
  });

  it("are found at a pixel, and with WFS", async () => {
    const { maps, features, settled } = await start();
    await settled();
    const click = async (i: number) =>
      maps.getFeatureInfo({
        layers: ["sigmet"],
        crs: "EPSG:3857",
        bbox: [-3_000_000, -3_000_000, 3_000_000, 3_000_000],
        width: 100,
        height: 100,
        i,
        j: 50,
        infoFormat: "application/geo+json",
      });
    expect((await click(50)).answers[0]?.content).toMatchObject({
      features: [{ properties: { hazard: "TURB", rawText: "SIGMET 1" } }],
    });
    expect((await click(5)).answers).toEqual([]);
    const page = await features.getFeature({
      typeName: "sigmet",
      filter: { op: "=", field: "hazard", value: "ICE" },
    });
    expect(page.features.map(({ properties }) => properties?.["seriesId"])).toEqual(["2"]);
  });

  it("go away by themselves when they are over", async () => {
    const { settled, picture, features } = await start();
    await settled();
    expect(at(await picture([35, -20, 65, 20]), 100, 60)).not.toEqual(NOTHING);
    await vi.waitFor(
      async () => expect(at(await picture([35, -20, 65, 20]), 100, 60)).toEqual(NOTHING),
      { timeout: 12_000, interval: 500 },
    );
    expect((await features.getFeature({ typeName: "sigmet" })).features).toHaveLength(3);
  }, 20_000);

  it("say why they cannot be loaded, and the map still works", async () => {
    const { settled, picture, weather, statuses } = await start({ proxy: "/not-there?{url}" });
    const status = await settled();
    expect(status).toMatchObject({ type: "failed", reports: 0 });
    expect(status).not.toHaveProperty("loadedAt");
    expect(at(await picture([-20, -20, 20, 20]), 50, 50)).toEqual(NOTHING);
    // It was tried less than a minute ago.
    await weather.request({ type: "refresh" });
    expect(statuses.length).toBeLessThan(2);
  });
});

describe("G-AIRMETs", () => {
  it("are drawn dashed, and only those of now", async () => {
    const { settled, picture, features } = await start({
      fetcher: plugin("fetcher"),
      layers: ["sigmet", "gairmet"],
    });
    expect(await settled("gairmet")).toMatchObject({ type: "loaded", reports: 1 });
    // The lower edge, which goes from 50 to 150.
    const image = await picture([-115, 25, -95, 45], 200, "gairmet");
    const edge = Array.from({ length: 80 }, (_, index) => at(image, 60 + index, 150)[3] ?? 0);
    expect(edge.filter((alpha) => alpha > 200).length).toBeGreaterThan(30);
    expect(edge.filter((alpha) => alpha < 100).length).toBeGreaterThan(10);
    const { features: found } = await features.getFeature({ typeName: "gairmet" });
    expect(found.map(({ properties }) => properties?.["hazard"])).toEqual(["TURB-LO"]);
  });
});

describe("PIREPs", () => {
  const SEVERE = [185, 28, 28, 255];
  const pireps = {
    fetcher: plugin("fetcher"),
    layers: [{ product: "pirep", plainReports: true }],
  } as const;

  it("are drawn as symbols of their size, without those that are old", async () => {
    const { settled, picture } = await start(pireps);
    expect(await settled("pirep")).toMatchObject({ type: "loaded", reports: 3, problems: 0 });
    // A pixel is a fifth of a degree, so the symbol goes from 84 to 116.
    const image = await picture([-20, -20, 20, 20], 200, "pirep");
    expect(has(image, SEVERE)).toBe(true);
    const drawn = Array.from({ length: 200 * 200 }, (_, index) => index).filter(
      (index) => (image.data[index * 4 + 3] ?? 0) > 0,
    );
    const columns = drawn.map((index) => index % 200);
    // The old one would be at 50, and the icing is at 150.
    expect(Math.min(...columns)).toBeGreaterThanOrEqual(84);
    expect(Math.max(...columns)).toBeGreaterThan(140);
    expect(Math.max(...columns)).toBeLessThanOrEqual(166);
  });

  it("are only those of turbulence and icing, unless the others are asked for", async () => {
    const { settled } = await start({ ...pireps, layers: ["pirep"] });
    expect(await settled("pirep")).toMatchObject({ type: "loaded", reports: 2 });
  });

  it("fit from image to image", async () => {
    const { settled, picture } = await start(pireps);
    await settled("pirep");
    const whole = await picture([-20, -20, 20, 20], 200, "pirep");
    const right = await picture([0, -20, 20, 0], 100, "pirep");
    for (let y = 0; y < 30; y += 1) {
      for (let x = 0; x < 30; x += 1) {
        const [a, b] = [at(right, x, y), at(whole, x + 100, y + 100)];
        // WebKit rounds differently in images of other sizes.
        const difference = Math.max(...a.map((value, index) => Math.abs(value - (b[index] ?? 0))));
        expect(difference).toBeLessThanOrEqual(2);
      }
    }
  });

  it("have as many pixels as the screen", async () => {
    const { settled, maps } = await start(pireps);
    await settled("pirep");
    const { image } = await maps.getMap({
      layers: ["pirep"],
      crs: "EPSG:4326",
      bbox: [-4, -4, 4, 4],
      width: 80,
      height: 80,
      pixelRatio: 2,
    });
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    context?.drawImage(image, 0, 0);
    const data = context?.getImageData(0, 0, image.width, image.height) ?? new ImageData(1, 1);
    const rows = Array.from({ length: data.height }, (_, y) => y).filter((y) =>
      Array.from({ length: data.width }, (_, x) => at(data, x, y)[3] ?? 0).some((a) => a > 0),
    );
    const [first = 0, last = 0] = [rows[0], rows.at(-1)];
    expect(last - first).toBeGreaterThan(32);
    expect(last - first).toBeLessThanOrEqual(64);
  });

  it("are found where they are drawn, the worst first, and with WFS", async () => {
    const { settled, maps, features } = await start(pireps);
    await settled("pirep");
    const click = async (i: number) => {
      const { answers } = await maps.getFeatureInfo({
        layers: ["pirep"],
        crs: "EPSG:4326",
        bbox: [-20, -20, 20, 20],
        width: 200,
        height: 200,
        i,
        j: 100,
        infoFormat: "application/geo+json",
        featureCount: 5,
      });
      return answers;
    };
    expect((await click(110))[0]?.content).toMatchObject({
      features: [
        { properties: { aircraftType: "WORST" } },
        { properties: { aircraftType: "PLAIN" } },
      ],
    });
    expect(await click(125)).toEqual([]);
    const { features: found } = await features.getFeature({
      typeName: "pirep",
      filter: { op: "=", field: "aircraftType", value: "ICY" },
    });
    expect(found[0]?.properties).toMatchObject({ label: "Moderate icing" });
  });
});

/** What a click on these stations answers. */
const stations = (...ids: readonly string[]) => [
  { features: ids.map((stationId) => ({ properties: { stationId } })) },
];

describe("METARs", () => {
  const metars = { fetcher: plugin("fetcher"), layers: ["metar"] } as const;

  it("are drawn as station plots that do not cover each other, those with TAFs first", async () => {
    const { settled, picture, maps, features } = await start(metars);
    expect(await settled("metar")).toMatchObject({ type: "loaded", reports: 3, problems: 0 });
    const click = async (longitude: number, degrees: number) => {
      const { answers } = await maps.getFeatureInfo({
        layers: ["metar"],
        crs: "EPSG:4326",
        bbox: [longitude - degrees, -degrees, longitude + degrees, degrees],
        width: 200,
        height: 200,
        i: 100,
        j: 100,
        infoFormat: "application/geo+json",
        featureCount: 5,
      });
      return answers.map(({ content }) => content);
    };
    // The file of the stations can come after that of the METARs.
    await vi.waitFor(async () => expect(await click(0, 40)).toMatchObject(stations("TAFS")));
    expect(await click(60, 40)).toMatchObject(stations("EAST"));
    // With more room, both are there.
    expect(await click(0, 0.4)).toMatchObject(stations("AAAA"));
    expect(await click(1, 0.4)).toMatchObject(stations("TAFS"));
    // The circle has the color of IFR.
    expect(has(await picture([-1, -1, 1, 1], 200, "metar"), [220, 38, 38, 255])).toBe(true);
    // WFS has all of them, at every scale.
    expect((await features.getFeature({ typeName: "metar" })).features).toHaveLength(3);
    // The numbers are a part of the symbol, so they stay in an image without texts.
    const box = [-1, -1, 1, 1] as const;
    const without = await picture(box, 200, "metar", false);
    expect(without.data).toEqual((await picture(box, 200, "metar")).data);
    const map = { layers: ["metar"], crs: "EPSG:4326", bbox: box, width: 200, height: 200 };
    expect((await maps.getLabels(map)).labels).toEqual([]);
  });
});

describe("the options", () => {
  it("can give a layer another name and title", async () => {
    const { features } = await start({
      fetcher: plugin("fetcher"),
      layers: [{ product: "sigmet", name: "hazards", title: "Hazards" }],
    });
    expect(await features.getFeatureTypes()).toMatchObject([{ name: "hazards", title: "Hazards" }]);
  });

  it.each<[Partial<AvwxOptions>, RegExp]>([
    [{ fetcher: plugin("no-fetcher") }, /not a function/],
    [{ fetcher: plugin("fetcher"), proxy: "/p?{url}" }, /not both/],
    [{ proxy: "/p" }, /needs \{url\}/],
    [{ refreshMinutes: 0.5 }, /refreshMinutes/],
    [
      { layers: ["sigmet", { product: "gairmet", name: "sigmet" }] },
      /There is a layer "sigmet" already/,
    ],
  ])("are refused: %o", async (options, message) => {
    await expect(start(options)).rejects.toThrow(message);
  });
});
