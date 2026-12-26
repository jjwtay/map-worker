import type { OutdatedArea } from "@map-worker/core";
import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { wms } from "../../src/index.js";
import { add, addSquare, map, pluginUrl, start } from "./helpers.js";
import type { InfoContract } from "./plugins/info-contract.js";
import type { SquareContract } from "./plugins/square-contract.js";

describe("the client", () => {
  it("says which images of its own layers are outdated", async () => {
    const client = await start();
    const other = await client.worker.addProtocol(wms());
    const red = await addSquare(client, { name: "red", color: "#f00" });
    const [ofClient, ofOther] = [vi.fn(), vi.fn()];
    const stop = client.wms.on("outdated", (area) => {
      expectTypeOf(area).toEqualTypeOf<OutdatedArea>();
      ofClient(area);
    });
    other.on("outdated", ofOther);
    const area = { layer: "red", crs: "EPSG:3857", bbox: [0, 0, 9, 9] } as const;
    red.send({ type: "square:invalidate", area });
    await red.request({ type: "square:heard" });
    stop();
    red.send({ type: "square:invalidate", area });
    await red.request({ type: "square:heard" });
    expect(ofClient).toHaveBeenCalledExactlyOnceWith(area);
    expect(ofOther).not.toHaveBeenCalled();
  });
});

describe("addLayers", () => {
  it("puts what the plugin says into the capabilities, with the details for WMS", async () => {
    const client = await start();
    const plugin = await addSquare(client, { name: "group", color: "#f00", children: ["a"] });
    await client.wms.addLayers(plugin, {
      capabilities: {
        a: {
          Abstract: "The first",
          Dimension: [{ kind: "Dimension", name: "time", units: "ISO8601", value: "2026" }],
        },
      },
    });
    const { Layer } = (await client.wms.getCapabilities()).Capability;
    expect(Layer?.Layer).toEqual([
      {
        kind: "Layer",
        Name: "group",
        Title: "group",
        CRS: ["EPSG:3857"],
        Style: [
          { kind: "Style", Name: "day", Title: "day" },
          { kind: "Style", Name: "night", Title: "night" },
        ],
        Layer: [
          {
            kind: "Layer",
            Name: "a",
            Title: "a",
            Abstract: "The first",
            Dimension: [{ kind: "Dimension", name: "time", units: "ISO8601", value: "2026" }],
          },
        ],
      },
    ]);
  });

  it("puts the bounds and scales of a layer into the capabilities", async () => {
    const client = await start();
    const more = { title: "Ships", bounds: [170, -10, 175, 5], minScaleDenominator: 5000 } as const;
    await add<InfoContract>(client, { url: pluginUrl("info"), options: { name: "ships", more } });
    const { Layer } = (await client.wms.getCapabilities()).Capability;
    expect(Layer?.Layer?.[0]).toMatchObject({
      Title: "Ships",
      EX_GeographicBoundingBox: {
        westBoundLongitude: 170,
        southBoundLatitude: -10,
        eastBoundLongitude: 175,
        northBoundLatitude: 5,
      },
      MinScaleDenominator: 5000,
    });
  });

  it("can be undone, and leaves the plugin to the others", async () => {
    const client = await start();
    const other = await client.worker.addProtocol(wms());
    const options = { name: "red", color: "#f00" } as const;
    const { plugin, layers } = await add<SquareContract>(client, {
      url: pluginUrl("square"),
      options,
    });
    await other.addLayers(plugin);
    const changed = vi.fn();
    const stop = client.wms.on("capabilities", changed);
    await layers.remove();
    expect(changed).toHaveBeenCalledExactlyOnceWith({ updateSequence: "2" });
    stop();
    await expect(client.wms.getMap(map("red"))).rejects.toMatchObject({ code: "LayerNotDefined" });
    await other.getMap(map("red"));
    await client.wms.addLayers(plugin);
    await client.wms.getMap(map("red"));
    expect(await plugin.request({ type: "square:heard" })).toMatchObject({ drawn: 1 });
    expect(changed).toHaveBeenCalledOnce();
  });
});
