import { avwx, type AvwxLayer } from "@map-worker/avwx";
import { MapWorker } from "@map-worker/core";
import { type LegendPart, wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished } from "vitest";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;

async function legendOf(layer: AvwxLayer, more: object = {}): Promise<readonly LegendPart[]> {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const weather = await worker.use(
    avwx({ url: plugin("entry"), fetcher: plugin("fetcher"), layers: [layer] }),
  );
  const client = await worker.addProtocol(wms());
  await client.addLayers(weather);
  const { entries } = await client.getLegendGraphic({
    layer: layer.name ?? layer.product,
    output: "entries",
    ...more,
  });
  return entries;
}

const titles = (entries: readonly LegendPart[]) => entries.map(({ title }) => title);

function pixelsOf(entries: readonly LegendPart[], start: string): ImageData {
  const image = entries.find(({ title }) => title?.startsWith(start))?.image;
  const context = image && new OffscreenCanvas(image.width, image.height).getContext("2d");
  if (!image || !context) throw new Error(`no entry "${start}"`);
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

const at = ({ data, width }: ImageData, x: number, y: number): readonly number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

/** How many pixels are nearly of a color. */
function count({ data }: ImageData, color: readonly [number, number, number]): number {
  let found = 0;
  for (let index = 0; index < data.length; index += 4) {
    const isNear = color.every((value, i) => Math.abs((data[index + i] ?? 0) - value) < 25);
    found += isNear && (data[index + 3] ?? 0) > 200 ? 1 : 0;
  }
  return found;
}

/** How often a line across the symbol, at a height, begins and ends. */
const changes = (image: ImageData, y: number): number =>
  Array.from({ length: image.width }, (_, x) => (at(image, x, y)[3] ?? 0) > 128).filter(
    (isDrawn, x, all) => x > 0 && isDrawn !== all[x - 1],
  ).length;

describe("the legend of SIGMETs", () => {
  it("has the hazards with the texts of the map, and what is still to begin", async () => {
    expect(titles(await legendOf({ product: "sigmet" }))).toEqual([
      "Thunderstorms (TS, CONV)",
      "Turbulence (TURB), mountain waves (MTW)",
      "Icing (ICE)",
      "Low ceiling or visibility (IFR)",
      "Tropical cyclone (TC)",
      "Volcanic ash (VA), radioactive cloud (RDOACT CLD)",
      "Duststorm (DS), sandstorm (SS)",
      "Another hazard",
      "Dotted edge: begins later",
    ]);
  });

  it("has a box as an area on the map, all of it in the symbol", async () => {
    const entries = await legendOf({ product: "sigmet" });
    const image = pixelsOf(entries, "Turbulence");
    expect([image.width, image.height]).toEqual([20, 20]);
    expect(at(image, 10, 2)).toEqual([194, 65, 12, 255]);
    const [red = 0, , , alpha = 0] = at(image, 10, 10);
    expect(red).toBeGreaterThan(150);
    expect(alpha).toBeGreaterThan(40);
    expect(alpha).toBeLessThan(60);
    expect(at(image, 10, 0)[3]).toBe(0);
    expect(at(image, 10, 19)[3]).toBe(0);
    expect(changes(image, 2)).toBe(2);
  });

  it("has dots for what is still to begin", async () => {
    const image = pixelsOf(await legendOf({ product: "sigmet" }), "Dotted");
    expect(changes(image, 2)).toBeGreaterThan(3);
  });

  it("is as sharp as the screen", async () => {
    const image = pixelsOf(await legendOf({ product: "sigmet" }, { pixelRatio: 2 }), "Icing");
    expect([image.width, image.height]).toEqual([40, 40]);
    expect(at(image, 20, 0)[3]).toBe(0);
    expect(at(image, 20, 5)).toEqual([29, 78, 216, 255]);
  });
});

describe("the legend of G-AIRMETs", () => {
  it("has the hazards, also of a layer with another name", async () => {
    expect(titles(await legendOf({ product: "gairmet", name: "airmets" }))).toEqual([
      "Turbulence (TURB)",
      "Icing (ICE)",
      "Low ceiling or visibility (IFR)",
      "Mountains hidden (MTN OBSC)",
      "Low-level wind shear (LLWS)",
      "Strong surface wind (SFC WND)",
      "Freezing level, with its height",
      "Several freezing levels (FZLVL)",
      "Another hazard",
    ]);
  });

  it("has a line for a freezing level", async () => {
    const image = pixelsOf(await legendOf({ product: "gairmet" }), "Freezing level");
    expect(changes(image, 10)).toBeGreaterThan(3);
    expect(changes(image, 4)).toBe(0);
    expect(changes(image, 16)).toBe(0);
  });
});

describe("the legend of PIREPs", () => {
  const hazards = [
    "No turbulence",
    "Smooth to light turbulence",
    "Light turbulence",
    "Light to moderate turbulence",
    "Moderate turbulence",
    "Moderate to severe turbulence",
    "Severe turbulence",
    "Extreme turbulence",
    "Turbulence of unknown intensity",
    "Low-level wind shear",
    "No icing",
    "No icing, inferred",
    "Trace icing",
    "Trace to light icing",
    "Light icing",
    "Light to moderate icing",
    "Moderate icing",
    "Moderate to severe icing",
    "Severe icing",
    "Icing of unknown intensity",
  ];

  it("has each strength, and the aircraft that the layer has", async () => {
    expect(titles(await legendOf({ product: "pirep" }))).toEqual([
      ...hazards,
      "Urgent report of something else",
    ]);
    expect(titles(await legendOf({ product: "pirep", plainReports: true }))).toEqual([
      ...hazards,
      "Report of something else",
    ]);
  });

  it("has the symbols of the map, as large as asked for", async () => {
    const small = pixelsOf(await legendOf({ product: "pirep" }), "Severe icing");
    expect([small.width, small.height]).toEqual([20, 20]);
    const large = pixelsOf(
      await legendOf({ product: "pirep" }, { width: 40, height: 32 }),
      "Severe icing",
    );
    expect([large.width, large.height]).toEqual([40, 32]);
    const red = [185, 28, 28] as const;
    expect(count(small, red)).toBeGreaterThan(5);
    expect(count(large, red)).toBeGreaterThan(count(small, red));
    // It is in the middle: the bowl of the icing is as far from the left as from the right.
    const columns = Array.from({ length: 40 }, (_, x) =>
      Array.from({ length: 32 }, (__, y) => at(large, x, y)[3] ?? 0).some((alpha) => alpha > 0),
    );
    expect(Math.abs(columns.indexOf(true) - (39 - columns.lastIndexOf(true)))).toBeLessThan(2);
  });
});

describe("the legend of METARs", () => {
  it("has the flight categories and the cover of the sky", async () => {
    const entries = await legendOf({ product: "metar" });
    expect(titles(entries)).toEqual([
      "VFR: visual flight rules",
      "MVFR: marginal visual flight rules",
      "IFR: instrument flight rules",
      "LIFR: low instrument flight rules",
      "Clear sky",
      "Few clouds",
      "Scattered clouds",
      "Broken clouds",
      "Overcast",
      "Sky hidden",
      "Sky not known",
    ]);
    expect(count(pixelsOf(entries, "VFR"), [21, 128, 61])).toBeGreaterThan(20);
    expect(count(pixelsOf(entries, "LIFR"), [192, 38, 211])).toBeGreaterThan(20);
    // The circle is in the middle, but for how each browser smooths its edge.
    const clear = pixelsOf(entries, "Clear");
    const [top = 0, bottom = 0] = [1, 18].map((y) => at(clear, 10, y)[3]);
    expect(top).toBeGreaterThan(150);
    expect(Math.abs(top - bottom)).toBeLessThan(20);
    expect(at(pixelsOf(entries, "Overcast"), 10, 10)).not.toEqual([255, 255, 255, 255]);
    expect(at(clear, 10, 10)).toEqual([255, 255, 255, 255]);
  });
});
