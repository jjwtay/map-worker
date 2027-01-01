import { Proj4Projection } from "@mapez/mapi-proj4";
import type { InfoRequest, MapFeature, PlacedLabel } from "@map-worker/core/plugin";
import { MapSystems } from "@map-worker/toolkit/drawing";
import { type LiveLayer, LiveLayers, refreshTime } from "@map-worker/toolkit/live";
import { MemoryStore } from "@map-worker/toolkit/store";
import { describe, expect, expectTypeOf, it, vi } from "vitest";

const { signal } = new AbortController();
const town = (id: string): MapFeature => ({
  id,
  geometry: { type: "Point", coordinates: [0, 0] },
  properties: {},
});

const TEXT: PlacedLabel = {
  id: "1",
  text: "Bern",
  font: "11px sans-serif",
  lineHeight: 13,
  color: "#333333",
  size: { width: 30, height: 16 },
  order: 0,
  spots: [{ at: [7.4, 46.9], x: 0, y: 0 }],
  chosen: 0,
};

/** A layer that does nothing, and says what was asked of it. */
function layerOf(name: string) {
  const image = {} as OffscreenCanvas;
  const layer = {
    name,
    title: `The ${name}`,
    store: new MemoryStore([{ name, fields: [], features: ["1", "2", "3"].map(town) }]),
    status: { type: "loaded", from: name } as const,
    start: vi.fn<() => void>(),
    stop: vi.fn<() => void>(),
    refresh: vi.fn<() => Promise<void>>(async () => {}),
    render: vi.fn<LiveLayer["render"]>(async () => image),
    idsAt: vi.fn<LiveLayer["idsAt"]>(async () => ["3", "1"]),
    labels: vi.fn<NonNullable<LiveLayer["labels"]>>(() => [TEXT]),
  };
  return { layer, image };
}

const click = (layer: string): InfoRequest<"application/geo+json"> => ({
  layer,
  crs: "EPSG:3857",
  bbox: [0, 0, 10, 10],
  width: 10,
  height: 10,
  pixelRatio: 1,
  i: 4,
  j: 5,
  infoFormat: "application/geo+json",
  featureCount: 2,
});

describe("LiveLayers", () => {
  it("starts and stops all of its layers", () => {
    const [a, b] = [layerOf("a").layer, layerOf("b").layer];
    const layers = new LiveLayers([a, b]);
    expect(a.start).not.toHaveBeenCalled();
    layers.start();
    expect([a.start, b.start].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    layers.stop();
    expect([a.stop, b.stop].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
  });

  it("lists them for the core, in their order", () => {
    const layers = new LiveLayers([layerOf("b").layer, layerOf("a").layer]);
    expect(layers.list()).toMatchObject([
      { name: "b", title: "The b", queryable: true },
      { name: "a", title: "The a", queryable: true },
    ]);
    expect(layers.list()[0]?.crs).toContain("EPSG:3857");
  });

  it("gives the texts of a layer, each once, also when there are two worlds", async () => {
    const { layer } = layerOf("a");
    const { labels: _, ...without } = layerOf("b").layer;
    const layers = new LiveLayers<LiveLayer>([layer, without]);
    const { i: _i, j: _j, infoFormat: _format, featureCount: _count, ...request } = click("a");
    const pacific = { ...request, crs: "EPSG:4326", bbox: [170, -10, 190, 10] } as const;
    expect(await layers.labels(pacific)).toEqual([TEXT]);
    expect(layer.labels.mock.calls.length).toBeGreaterThan(1);
    expect(await layers.labels({ ...request, layer: "b" })).toEqual([]);
    await expect(layers.labels({ ...request, layer: "c" })).rejects.toThrow('"c"');
  });

  it("draws and finds in the systems of the application", async () => {
    const { layer } = layerOf("a");
    const systems = new MapSystems({
      projections: (definition) => new Proj4Projection(definition),
      crs: ["EPSG:5041"],
    });
    const layers = new LiveLayers([layer], systems);
    expect(layers.list()[0]?.crs).toEqual(systems.names);
    const request = { ...click("a"), crs: "EPSG:5041" };
    const { projection } = systems.viewOf(request);
    await layers.render(request, signal);
    expect(layer.render.mock.calls[0]?.[0].projection).toBe(projection);
    await layers.featureInfo(request, signal);
    expect(layer.idsAt.mock.calls[0]?.[0].projection).toBe(projection);
    const elsewhere = { ...request, crs: "EPSG:2056" };
    await expect(layers.render(elsewhere, signal)).rejects.toThrow('"EPSG:2056" is not possible');
  });

  it("refuses two with the same name", () => {
    expect(() => new LiveLayers([layerOf("a").layer, layerOf("a").layer])).toThrow(
      expect.objectContaining({ code: "DuplicateLayer", message: 'There is a layer "a" already' }),
    );
  });

  it("finds one by its name, with its own type", () => {
    const { layer } = layerOf("a");
    const layers = new LiveLayers([layer]);
    expect(layers.get("a")).toBe(layer);
    expectTypeOf(layers.get("a").status.from).toEqualTypeOf<string>();
    expect(() => layers.get("b")).toThrow(expect.objectContaining({ code: "LayerNotDefined" }));
  });

  it("loads one of them now, or all", async () => {
    const [a, b] = [layerOf("a").layer, layerOf("b").layer];
    const layers = new LiveLayers([a, b]);
    await layers.refresh("a");
    expect([a.refresh, b.refresh].map(({ mock }) => mock.calls.length)).toEqual([1, 0]);
    await layers.refresh();
    expect([a.refresh, b.refresh].map(({ mock }) => mock.calls.length)).toEqual([2, 1]);
    await expect(layers.refresh("c")).rejects.toThrow('There is no layer "c"');
  });

  it("draws the layer of a request", async () => {
    const { layer, image } = layerOf("a");
    const request = click("a");
    expect(await new LiveLayers([layer]).render(request, signal)).toBe(image);
    expect(layer.render).toHaveBeenCalledWith(expect.objectContaining(request), signal);
  });

  it("answers a click with what is there, the topmost first", async () => {
    const { layer } = layerOf("a");
    const layers = new LiveLayers([layer]);
    const found = await layers.featureInfo(click("a"), signal);
    expect(found?.features.map(({ id }) => id)).toEqual(["3", "1"]);
    expect(layer.idsAt).toHaveBeenCalledWith(
      expect.objectContaining(click("a")),
      { i: 4, j: 5, count: 2 },
      signal,
    );
    layer.idsAt.mockResolvedValue([]);
    expect(await layers.featureInfo(click("a"), signal)).toBeUndefined();
  });
});

describe("refreshTime", () => {
  it("gives minutes in milliseconds, and refuses less than one", () => {
    expect(refreshTime(2)).toBe(120_000);
    for (const wrong of [0, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => refreshTime(wrong)).toThrow("refreshMinutes has to be at least 1");
    }
  });
});
