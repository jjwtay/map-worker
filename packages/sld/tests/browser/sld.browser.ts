import { MapWorker } from "@map-worker/core";
import { features } from "@map-worker/features";
import { stylesOf } from "@map-worker/sld";
import { wms } from "@map-worker/wms";
import { expect, it, onTestFinished } from "vitest";

import { area, fill, filter, is, line, REST, rule, sld, stroke } from "../sld-xml.ts";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;

/** A square of 8 degrees around a longitude. */
const country = (id: string, x: number, people: number | null) => ({
  id,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [x - 4, -4],
        [x + 4, -4],
        [x + 4, 4],
        [x - 4, 4],
        [x - 4, -4],
      ],
    ],
  },
  properties: { people },
});

it("draws a layer that is on the map as the document says", async () => {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const data = {
    type: "FeatureCollection",
    features: [country("few", -10, 7), country("many", 0, 9000), country("unknown", 10, null)],
  } as const;
  const plugin = await worker.use(features({ url, layers: [{ name: "countries", data }] }));
  const client = await worker.addProtocol(wms());
  await client.addLayers(plugin);

  const { styles, reports } = stylesOf(
    sld(
      rule("Few", filter(is("LessThan", "people", 1000)), area(fill("#ff0000"))) +
        rule("Others", REST, area(fill("#0000ff"))),
      rule("Border", "", line(stroke("#00ff00", 4))),
    ),
  );
  expect(reports).toEqual([]);
  await plugin.request({ type: "styles", layer: "countries", styles });

  const { image } = await client.getMap({
    layers: ["countries"],
    styles: ["test"],
    crs: "EPSG:4326",
    bbox: [-15, -5, 15, 5],
    width: 300,
    height: 100,
  });
  const context = new OffscreenCanvas(300, 100).getContext("2d");
  context?.drawImage(image, 0, 0);
  const at = (x: number, y: number) => context?.getImageData(x, y, 1, 1).data.join(",");
  expect([50, 150, 250].map((x) => at(x, 50))).toEqual([
    "255,0,0,255",
    "0,0,255,255",
    "0,0,255,255",
  ]);
  expect(at(50, 10)).toBe("0,255,0,255");

  const { entries } = await client.getLegendGraphic({
    layer: "countries",
    style: "test",
    output: "entries",
  });
  expect(entries.map(({ title }) => title)).toEqual(["Few", "Others", "Border"]);
});
