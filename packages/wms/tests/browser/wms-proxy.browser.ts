import { describe, expect, expectTypeOf, it } from "vitest";

import type { WmsProxyContract } from "../../examples/wms-proxy.js";
import { add, addSquare, BLUE, map, pixel, RED, start } from "./helpers.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("../../examples/wms-proxy.ts", here).href;
const server = new URL("/fake-wms", here).href;

describe("the example of a proxy", () => {
  it("has the layers of the server, beside those of other plugins", async () => {
    const client = await start();
    await add(client, { url, options: { url: server, prefix: "far:" } });
    await addSquare(client, { name: "near", color: "#00f", half: true, crs: ["EPSG:4326"] });
    const layers = (await client.wms.getCapabilities()).Capability.Layer?.Layer ?? [];
    // The group of the server has no name, so its layers take its place, with what they inherit.
    expect(layers.map(({ Name }) => Name)).toEqual(["far:roads", "far:broken", "near"]);
    expect(layers[0]?.CRS).toEqual(["EPSG:3857", "EPSG:4326"]);
    const { image } = await client.wms.getMap({
      ...map("far:roads", "near"),
      styles: ["red", ""],
      crs: "EPSG:4326",
      bbox: [-10, 40, 5, 50],
    });
    expect(await pixel(image, 1, 1)).toEqual(BLUE);
    expect(await pixel(image, 1, 8)).toEqual(RED);
  });

  it("gives the error of the server", async () => {
    const client = await start();
    await add(client, { url, options: { url: server } });
    await expect(client.wms.getMap(map("broken"))).rejects.toMatchObject({
      code: "PluginFailed",
      message: expect.stringContaining("out of order"),
    });
  });

  it("passes on what is at a pixel, as the server says it", async () => {
    const client = await start();
    const far = await add<WmsProxyContract>(client, {
      url,
      options: { url: server, prefix: "far:" },
    });
    const { Request } = (await client.wms.getCapabilities()).Capability;
    expect(Request.GetFeatureInfo?.Format).toEqual(["text/plain", "text/xml"]);
    const ask = (layer: string) =>
      far.layers.getFeatureInfo({
        ...map(layer),
        crs: "EPSG:4326",
        bbox: [-10, 40, 5, 50],
        infoFormat: "text/plain",
        i: 3,
        j: 4,
        featureCount: 2,
      });
    const { answers } = await ask("far:roads");
    expectTypeOf(answers[0]?.content).toEqualTypeOf<string | undefined>();
    expect(answers[0]?.content).toBe("roads text/plain 3 4 2 40,-10,50,5");
    await expect(ask("far:broken")).rejects.toThrow("out of order");
  });
});
