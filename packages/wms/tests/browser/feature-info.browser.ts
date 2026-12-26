import { describe, expect, expectTypeOf, it } from "vitest";

import type { FeatureInfoAnswer } from "../../src/index.js";
import { add, addSquare, type Client, map, pluginUrl, start } from "./helpers.js";
import type { InfoContract, Seen } from "./plugins/info-contract.js";

const addInfo = (client: Client, name: string, more: Partial<InfoContract["options"]> = {}) =>
  add<InfoContract>(client, {
    url: pluginUrl("info"),
    options: { name, queryable: true, ...more },
  });

const seen = { infoFormat: "application/x-seen", i: 3, j: 4 } as const;
const html = { infoFormat: "text/html", i: 3, j: 4 } as const;

const layersOf = (answers: readonly FeatureInfoAnswer<unknown>[]): readonly string[] =>
  answers.map(({ layer }) => layer);

describe("getFeatureInfo of the client", () => {
  it("asks every layer that can be queried, the topmost first", async () => {
    const client = await start();
    await addSquare(client, { name: "background", color: "#f00" });
    await addInfo(client, "ships");
    await addInfo(client, "kml");
    const result = await client.wms.getFeatureInfo({
      ...map("background", "ships", "kml"),
      ...html,
    });
    expect(result).toEqual({
      answers: [
        { layer: "kml", infoFormat: "text/html", content: "<b>kml</b>" },
        { layer: "ships", infoFormat: "text/html", content: "<b>ships</b>" },
      ],
      failed: [],
    });
    expectTypeOf(result.answers[0]?.content).toEqualTypeOf<unknown>();
  });

  it("gives the plugin the map, and the pixel rounded down", async () => {
    const client = await start();
    const kml = await addInfo(client, "kml");
    const options = { ...map("kml"), styles: ["day"], pixelRatio: 2, time: "2026" };
    const { answers } = await kml.layers.getFeatureInfo({
      ...options,
      ...seen,
      i: 3.9,
      featureCount: 5,
    });
    expect(answers[0]?.content.request).toEqual({
      layer: "kml",
      style: "day",
      crs: "EPSG:3857",
      bbox: [0, 0, 100, 100],
      width: 10,
      height: 10,
      pixelRatio: 2,
      time: "2026",
      infoFormat: "application/x-seen",
      i: 3,
      j: 4,
      featureCount: 5,
    });
    const usual = await kml.layers.getFeatureInfo({ ...map("kml"), ...seen });
    expect(usual.answers[0]?.content.request.featureCount).toBe(1);
  });

  it("only asks the queryLayers, which have to be in the map and can be queried", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    await addSquare(client, { name: "background", color: "#f00" });
    await addInfo(client, "ships");
    await addInfo(client, "kml");
    await addInfo(client, "off", { queryable: false });
    const ask = async (...queryLayers: string[]) =>
      client.wms.getFeatureInfo({ ...map("background", "ships", "kml"), ...html, queryLayers });
    expect(layersOf((await ask("ships")).answers)).toEqual(["ships"]);
    expect(layersOf((await ask("ships", "kml")).answers)).toEqual(["kml", "ships"]);
    await expect(ask("ships", "background")).rejects.toMatchObject({
      code: "LayerNotQueryable",
      layer: "background",
    });
    await expect(ask("off")).rejects.toMatchObject({ code: "LayerNotDefined", layer: "off" });
    await expect(
      client.wms.getFeatureInfo({ ...map("off"), ...html, queryLayers: ["off"] }),
    ).rejects.toMatchObject({ code: "LayerNotQueryable" });
  });

  it("leaves out a layer that has nothing there", async () => {
    const client = await start();
    await addInfo(client, "ships");
    await addInfo(client, "kml", { behavior: "nothing" });
    const { answers } = await client.wms.getFeatureInfo({ ...map("ships", "kml"), ...html });
    expect(layersOf(answers)).toEqual(["ships"]);
    await addSquare(client, { name: "red", color: "#f00" });
    expect(await client.wms.getFeatureInfo({ ...map("red"), ...html })).toEqual({
      answers: [],
      failed: [],
    });
  });

  it("is never cached", async () => {
    const client = await start();
    const kml = await addInfo(client, "kml");
    await client.wms.getFeatureInfo({ ...map("kml"), ...html });
    await client.wms.getFeatureInfo({ ...map("kml"), ...html });
    expect(await kml.plugin.request({ type: "info:count" })).toMatchObject({ asked: 2 });
  });

  it.each([{ i: -1 }, { i: 10 }, { j: 10 }, { j: Number.NaN }])(
    "refuses a pixel that is not in the map: %o",
    async (more) => {
      await expect(
        (await start()).wms.getFeatureInfo({ ...map("kml"), ...html, ...more }),
      ).rejects.toMatchObject({ code: "InvalidPoint" });
    },
  );

  it.each([{ featureCount: 0 }, { width: 0 }, { queryLayers: [] }, { timeoutMs: -1 }])(
    "rejects %o without asking the worker",
    async (more) => {
      await expect(
        (await start()).wms.getFeatureInfo({ ...map("kml"), ...html, ...more }),
      ).rejects.toBeInstanceOf(RangeError);
    },
  );

  it("has the errors of the map as well", async () => {
    const client = await start({ onLayerError: "draw-rest" });
    await addInfo(client, "kml");
    const options = { ...map("kml"), ...html };
    await expect(
      client.wms.getFeatureInfo({ ...options, layers: ["nope", "kml"] }),
    ).rejects.toMatchObject({ code: "LayerNotDefined" });
    await expect(client.wms.getFeatureInfo({ ...options, crs: "EPSG:1" })).rejects.toMatchObject({
      code: "InvalidCRS",
    });
  });
});

describe("getFeatureInfo of a plugin", () => {
  it("has the types of its contract, and only asks its own layers", async () => {
    const client = await start();
    await addInfo(client, "ships");
    const kml = await addInfo(client, "kml", { child: "inner" });
    // The map can be the one that is shown, with the layers of others.
    const both = map("inner", "ships", "kml");
    const { answers } = await kml.layers.getFeatureInfo({ ...both, ...seen });
    expectTypeOf(answers[0]?.content).toEqualTypeOf<Seen | undefined>();
    expect(layersOf(answers)).toEqual(["kml", "inner"]);
    const text = await kml.layers.getFeatureInfo({ ...both, ...html });
    expectTypeOf(text.answers[0]?.content).toEqualTypeOf<string | undefined>();
    await expect(
      kml.layers.getFeatureInfo({ ...both, ...html, queryLayers: ["ships"] }),
    ).rejects.toMatchObject({ code: "LayerNotDefined", layer: "ships" });
    const never = () =>
      // @ts-expect-error -- The contract has no such format.
      kml.layers.getFeatureInfo({ ...both, ...html, infoFormat: "text/plain" });
    await expect(never()).rejects.toMatchObject({ code: "InvalidFormat" });
  });

  it("is refused for a plugin that was removed", async () => {
    const kml = await addInfo(await start(), "kml");
    await kml.plugin.remove();
    await expect(kml.layers.getFeatureInfo({ ...map("kml"), ...html })).rejects.toMatchObject({
      code: "Closed",
    });
  });
});

describe("a layer that cannot answer", () => {
  it.each([
    [{ formats: ["application/x-seen"] }, "InvalidFormat"],
    [{ behavior: "throw" }, "PluginFailed"],
    [{ behavior: "uncloneable" }, "PluginFailed"],
    [{ behavior: "hang" }, "Timeout"],
  ] as const)("follows onLayerError: %o", async (more, code) => {
    const both = { ...map("kml", "bad"), ...html, timeoutMs: 100 };
    const strict = await start();
    await addInfo(strict, "kml");
    await addInfo(strict, "bad", more);
    await expect(strict.wms.getFeatureInfo(both)).rejects.toMatchObject({ code });
    const lenient = await start({ onLayerError: "draw-rest" });
    await addInfo(lenient, "kml");
    const bad = await addInfo(lenient, "bad", more);
    const { answers, failed } = await lenient.wms.getFeatureInfo(both);
    expect(layersOf(answers)).toEqual(["kml"]);
    expect(failed).toMatchObject([{ name: "MapWorkerError", code, layer: "bad" }]);
    const aborted = code === "Timeout" ? 1 : 0;
    expect(await bad.plugin.request({ type: "info:count" })).toMatchObject({ aborted });
  });

  it("is aborted with the request", async () => {
    const client = await start();
    const slow = await addInfo(client, "slow", { behavior: "hang" });
    const abort = new AbortController();
    const asking = client.wms.getFeatureInfo({ ...map("slow"), ...html, signal: abort.signal });
    abort.abort(new Error("moved on"));
    await expect(asking).rejects.toThrow("moved on");
    expect(await slow.plugin.request({ type: "info:count" })).toEqual({ asked: 1, aborted: 1 });
  });
});

describe("the capabilities", () => {
  it("have the formats of all plugins", async () => {
    const client = await start();
    const operation = async () =>
      (await client.wms.getCapabilities()).Capability.Request.GetFeatureInfo?.Format;
    await addSquare(client, { name: "red", color: "#f00" });
    expect(await operation()).toBeUndefined();
    await addInfo(client, "ships", { formats: ["text/html"] });
    await addInfo(client, "kml");
    expect(await operation()).toEqual(["text/html", "application/x-seen"]);
  });

  it.each([{ mute: true }, { formats: [] }])(
    "cannot say that a layer is queryable when its plugin has no answers: %o",
    async (more) => {
      await expect(addInfo(await start(), "kml", more)).rejects.toMatchObject({
        code: "InvalidLayer",
        layer: "kml",
      });
      await addInfo(await start(), "kml", { ...more, queryable: false });
    },
  );
});
