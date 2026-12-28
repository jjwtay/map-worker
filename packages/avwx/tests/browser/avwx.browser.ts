import { avwx, type AvwxOptions, type AvwxStatus } from "@map-worker/avwx";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;
const NOTHING = [0, 0, 0, 0];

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
  const picture = async (bbox: BoundingBox, size = 200, layer = "sigmet") => {
    const map = { layers: [layer], crs: "EPSG:4326", bbox, width: size, height: size };
    const { image } = await maps.getMap(map);
    const context = new OffscreenCanvas(size, size).getContext("2d");
    context?.drawImage(image, 0, 0);
    return context?.getImageData(0, 0, size, size) ?? new ImageData(size, size);
  };
  return { worker, weather, maps, features, statuses, settled, picture };
}

const at = ({ data, width }: ImageData, x: number, y: number): readonly number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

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
    expect(await settled()).toMatchObject({ type: "loaded", reports: 3, problems: 0 });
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
    expect((await features.getFeature({ typeName: "sigmet" })).features).toHaveLength(2);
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

describe("the options", () => {
  it("can give a layer another name and title", async () => {
    const { features } = await start({
      fetcher: plugin("fetcher"),
      layers: [{ product: "sigmet", name: "hazards", title: "Hazards" }],
    });
    expect(await features.getFeatureTypes()).toMatchObject([{ name: "hazards", title: "Hazards" }]);
  });

  it.each([
    [{ fetcher: plugin("no-fetcher") }, /not a function/],
    [{ fetcher: plugin("fetcher"), proxy: "/p?{url}" }, /not both/],
    [{ proxy: "/p" }, /needs \{url\}/],
    [{ refreshMinutes: 0.5 }, /refreshMinutes/],
  ])("are refused: %o", async (options, message) => {
    await expect(start(options)).rejects.toThrow(message);
  });
});
