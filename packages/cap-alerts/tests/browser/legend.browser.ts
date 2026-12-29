import { capAlerts } from "@map-worker/cap-alerts";
import { MapWorker } from "@map-worker/core";
import { type LegendPart, wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;

async function legendOf(more: object = {}): Promise<readonly LegendPart[]> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const layers = [{ name: "alerts", feed: "https://a.example/feed" }];
  const alerts = await worker.use(
    capAlerts({ url: plugin("entry"), fetcher: plugin("fetcher"), layers }),
  );
  const client = await worker.addProtocol(wms());
  await client.addLayers(alerts);
  const { entries } = await client.getLegendGraphic({
    layer: "alerts",
    output: "entries",
    ...more,
  });
  return entries;
}

function pixelsOf(entries: readonly LegendPart[], start: string) {
  const image = entries.find(({ title }) => title?.startsWith(start))?.image;
  const context = image && new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (!image || !context) throw new Error(`no entry "${start}"`);
  context.drawImage(image, 0, 0);
  const at = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data);
  /** How often a line across the symbol, at a height, begins and ends. */
  const changes = (y: number) =>
    Array.from({ length: image.width }, (_, x) => (at(x, y)[3] ?? 0) > 128).filter(
      (isDrawn, x, all) => x > 0 && isDrawn !== all[x - 1],
    ).length;
  return { size: [image.width, image.height], at, changes };
}

describe("the legend of alerts", () => {
  it("has the severities, the most severe one first, then the dashes and the agencies", async () => {
    expect((await legendOf()).map(({ title }) => title)).toEqual([
      "Extreme",
      "Severe",
      "Moderate",
      "Minor",
      "Severity unknown",
      "Dashed edge: only possible, as in a watch",
      "Green, or another color: given by the agency",
    ]);
  });

  it("has the areas as they are on the map", async () => {
    const entries = await legendOf();
    const severe = pixelsOf(entries, "Severe");
    expect(severe.size).toEqual([20, 20]);
    expect(severe.at(10, 2)).toEqual([239, 108, 0, 255]);
    expect(severe.at(10, 10)[3]).toBeGreaterThan(40);
    expect(severe.at(10, 10)[3]).toBeLessThan(60);
    expect(severe.changes(2)).toBe(2);
    expect(pixelsOf(entries, "Extreme").at(10, 3)).toEqual([211, 47, 47, 255]);
    expect(pixelsOf(entries, "Green").at(10, 2)).toEqual([67, 160, 71, 255]);
  });

  it("has dashes, also in the size that is asked for", async () => {
    const dashed = pixelsOf(await legendOf({ width: 40, height: 24 }), "Dashed");
    expect(dashed.size).toEqual([40, 24]);
    expect(dashed.changes(2)).toBeGreaterThan(3);
  });
});
