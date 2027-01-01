import {
  capAlerts,
  type CapAlertsContract,
  type CapAlertsOptions,
  type CapAlertsStatus,
} from "@map-worker/cap-alerts";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished, vi } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;
const ORANGE = [239, 108, 0, 255];
const BLUE = [30, 136, 229, 255];
const NOTHING = [0, 0, 0, 0];

/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 4_400_000, -10_637_318 - 4_400_000, 2e6 + 4_400_000, -10_637_318 + 4_400_000],
} as const;
/** The options for a layer with shapes. */
const withShapes = (shapes: Readonly<Record<string, string>>): Partial<CapAlertsOptions> => ({
  fetcher: plugin("fetcher"),
  layers: [{ name: "alerts", feed: "https://a.example/feed", shapes }],
});

async function start(more: Partial<CapAlertsOptions> = { fetcher: plugin("fetcher") }) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const statuses: CapAlertsStatus[] = [];
  const alerts = await worker.use(
    capAlerts({
      url: plugin("entry"),
      layers: [{ name: "alerts", feed: "https://a.example/feed" }],
      ...more,
    }),
  );
  alerts.on("message", (event) => void statuses.push(event.status));
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(alerts);
  await features.addLayers(alerts);
  const settled = async () => {
    let status: CapAlertsStatus = { type: "loading", alerts: 0 };
    await vi.waitFor(
      async () => {
        status = await alerts.request({ type: "status", layer: "alerts" });
        expect(status.type).not.toBe("loading");
      },
      { timeout: 10_000 },
    );
    return status;
  };
  const picture = async (bbox: BoundingBox) => {
    const map = { layers: ["alerts"], crs: "EPSG:4326", bbox, width: 400, height: 400 };
    const { image } = await maps.getMap(map);
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage(image, 0, 0);
    return (x: number, y: number) => Array.from(context?.getImageData(x, y, 1, 1).data ?? []);
  };
  return { alerts, maps, features, statuses, settled, picture };
}

const names = (features: readonly { readonly properties?: unknown }[]) =>
  features.map(({ properties }) => (properties as { event: string }).event);

describe("alerts", () => {
  it("are drawn in the color of their severity, the severe ones on top, without tests", async () => {
    const { settled, picture } = await start();
    expect(await settled()).toMatchObject({ type: "loaded", alerts: 4, withoutShape: 1 });
    // 10 pixels for each degree. The storm goes from 200 to 400, and the fog from 100 to 300.
    const at = await picture([-20, -20, 20, 20]);
    expect(at(150, 100)).toEqual(BLUE);
    expect(at(200, 150)).toEqual(ORANGE);
    // The edge of the storm covers that of the fog.
    expect(at(200, 100)).toEqual(ORANGE);
    expect(at(50, 50)).toEqual(NOTHING);
    expect((await picture([70, -20, 110, 20]))(200, 200)).toEqual(NOTHING);
  });

  it("are drawn and found in the systems of the application", async () => {
    const { maps, settled } = await start({
      fetcher: plugin("fetcher"),
      projections: plugin("projections"),
    });
    await settled();
    const view = { layers: ["alerts"], ...ARCTIC, width: 400, height: 400 };
    const { image } = await maps.getMap(view);
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage(image, 0, 0);
    const opacity = (x: number, y: number) => context?.getImageData(x, y, 1, 1).data[3];
    expect(opacity(250, 170)).toBeGreaterThan(0);
    expect(opacity(20, 20)).toBe(0);
    const click = async (i: number, j: number) =>
      maps.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    expect((await click(250, 170)).answers[0]?.content).toMatchObject({
      features: [{ properties: { event: "Storm" } }],
    });
    expect((await click(20, 20)).answers).toEqual([]);
  });

  it("can be without texts, which are there as data with the ids of clicks", async () => {
    const { settled, maps } = await start();
    await settled();
    const size = { width: 400, height: 400 };
    const view = {
      layers: ["alerts"],
      crs: "EPSG:4326",
      bbox: [-20, -20, 20, 20],
      ...size,
    } as const;
    /** How many pixels are nearly white: the edge around the letters. */
    const whites = async (labels: boolean) => {
      const context = new OffscreenCanvas(400, 400).getContext("2d");
      context?.drawImage((await maps.getMap({ ...view, labels })).image, 0, 0);
      const data = context?.getImageData(0, 0, 400, 400).data ?? [];
      return Array.from({ length: 160_000 }, (_, index) => index * 4).filter((index) =>
        [0, 1, 2, 3].every((channel) => (data[index + channel] ?? 0) > 240),
      ).length;
    };
    expect(await whites(true)).toBeGreaterThan(40);
    expect(await whites(false)).toBe(0);
    const { labels } = await maps.getLabels(view);
    expect(labels.map(({ layer, color }) => [layer, color]).toSorted()).toEqual([
      ["alerts", "#1e88e5"],
      ["alerts", "#ef6c00"],
    ]);
    const info = { ...view, i: 250, j: 170, infoFormat: "application/geo+json", featureCount: 9 };
    const [click] = (await maps.getFeatureInfo(info)).answers;
    const found = click?.content as Partial<CapAlertsContract["info"]["application/geo+json"]>;
    expect(found.features?.map(({ id }) => id).toSorted()).toEqual(
      labels.map(({ id }) => id).toSorted(),
    );
  });

  it("are found at a pixel, the topmost first, and with WFS also without a shape", async () => {
    const { settled, maps, features } = await start();
    await settled();
    const { answers } = await maps.getFeatureInfo({
      layers: ["alerts"],
      crs: "EPSG:4326",
      bbox: [-20, -20, 20, 20],
      width: 400,
      height: 400,
      i: 250,
      j: 170,
      infoFormat: "application/geo+json",
      featureCount: 9,
    });
    expect(answers[0]?.content).toMatchObject({
      features: [
        { properties: { event: "Storm", label: "Storm, severe, likely, expected soon" } },
        { properties: { event: "Fog" } },
      ],
    });
    const severe = await features.getFeature({
      typeName: "alerts",
      filter: { op: "=", field: "severity", value: "Severe" },
    });
    expect(names(severe.features).toSorted()).toEqual(["Rain", "Snow", "Storm"]);
    const snow = severe.features.find(({ geometry }) => geometry === null);
    expect(snow?.properties).toMatchObject({ event: "Snow", areaDesc: "Somewhere" });
  });

  it("take the shape of a code from a file of the application", async () => {
    const geometry = {
      type: "Polygon",
      coordinates: [
        [
          [120, -10],
          [140, -10],
          [140, 10],
          [120, 10],
          [120, -10],
        ],
      ],
    };
    const file = { type: "FeatureCollection", features: [{ id: "MDC031", geometry }] };
    const { settled, picture } = await start(
      withShapes({ UGC: `data:application/json,${JSON.stringify(file)}` }),
    );
    expect(await settled()).toMatchObject({ type: "loaded", alerts: 4, withoutShape: 0 });
    expect((await picture([110, -20, 150, 20]))(150, 100)).toEqual(ORANGE);
  });

  it("are still there when the file with the shapes cannot be used", async () => {
    const { settled, picture } = await start(withShapes({ UGC: "data:application/json,{}" }));
    const status = await settled();
    expect(status).toMatchObject({ type: "loaded", alerts: 4, withoutShape: 1 });
    expect(status).toHaveProperty("shapesProblem", expect.stringMatching(/shapes of UGC.*no feat/));
    expect((await picture([-20, -20, 20, 20]))(150, 100)).toEqual(BLUE);
  });

  it("go away by themselves when they are over", async () => {
    const { settled, picture, alerts } = await start();
    await settled();
    const box = [30, -20, 70, 20] as const;
    expect((await picture(box))(100, 120)).not.toEqual(NOTHING);
    await vi.waitFor(async () => expect((await picture(box))(100, 120)).toEqual(NOTHING), {
      timeout: 12_000,
      interval: 500,
    });
    expect(await alerts.request({ type: "status", layer: "alerts" })).toMatchObject({ alerts: 3 });
  }, 20_000);

  it("say why they cannot be loaded, and the map still works", async () => {
    const { settled, picture } = await start({ proxy: "/not-there?{url}" });
    expect(await settled()).toMatchObject({ type: "failed", alerts: 0 });
    expect((await picture([-20, -20, 20, 20]))(150, 100)).toEqual(NOTHING);
  });

  it("refuse options that cannot work", async () => {
    const layer = { name: "alerts", feed: "https://a.example/feed" };
    await expect(start({ layers: [layer, layer] })).rejects.toMatchObject({
      code: "DuplicateLayer",
    });
    await expect(start(withShapes({ UGC: "/a.json", SAME: "/b.json" }))).rejects.toThrow(
      /one kind/,
    );
    await expect(start({ refreshMinutes: 0 })).rejects.toThrow(/refreshMinutes/);
  });
});
