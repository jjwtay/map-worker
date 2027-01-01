import {
  aixm,
  type AixmContract,
  type AixmFile,
  type AixmFileStatus,
  type AixmLayer,
  type AixmOptions,
} from "@map-worker/aixm";
import { type BoundingBox, MapWorker } from "@map-worker/core";
import { wfs } from "@map-worker/wfs";
import { type GetMapOptions, type LayerLabel, wms } from "@map-worker/wms";
import { describe, expect, expectTypeOf, it, onTestFinished, vi } from "vitest";

import {
  airspace,
  element,
  linkTo,
  memberOf,
  messageOf,
  navaid,
  placeless,
  point,
  renamed,
  ring,
  segmentFrom,
  square,
  uuidOf,
  waypoint,
} from "../aixm-xml.ts";
import projections from "./plugins/projections.ts";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const plugin = (name: string) => new URL(`./plugins/${name}.ts`, here).href;
/** 20 pixels for each degree, with 0 and 0 at the pixel 200. */
const NEAR: BoundingBox = [-10, -10, 10, 10];
/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 2_200_000, -10_637_318 - 2_200_000, 2e6 + 2_200_000, -10_637_318 + 2_200_000],
} as const;
/** That is far away for points. */
const maxScaleDenominators = { Navaid: Infinity, DesignatedPoint: Infinity };
type Found = AixmContract["info"]["application/geo+json"];
type Pixels = (x: number, y: number) => readonly number[];

const fileOf = (id: string, ...members: readonly string[]): AixmFile => ({
  id,
  data: new Blob([messageOf(...members)]),
});

interface Start extends Partial<Omit<AixmOptions, "layers">> {
  readonly layers?: readonly AixmLayer[];
}

async function start({ layers = [{ name: "all", maxScaleDenominators }], ...more }: Start = {}) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const data = await worker.use(aixm({ url: plugin("entry"), layers, ...more }));
  const [maps, features] = await Promise.all([
    worker.addProtocol(wms()),
    worker.addProtocol(wfs()),
  ]);
  await Promise.all([maps.addLayers(data), features.addLayers(data)]);
  const settled = async (): Promise<readonly AixmFileStatus[]> => {
    let all: readonly AixmFileStatus[] = [];
    await vi.waitFor(
      async () => {
        all = await data.request({ type: "status" });
        expect(all.some(({ status }) => status.type === "loading")).toBe(false);
      },
      { timeout: 10_000 },
    );
    return all;
  };
  const load = async (...files: readonly AixmFile[]) => {
    await data.request({ type: "load", files });
    return settled();
  };
  const view = { crs: "EPSG:4326", bbox: NEAR, width: 400, height: 400 } as const;
  const imageOf = async (layer = "all", bbox = NEAR): Promise<ImageData> => {
    const { image } = await maps.getMap({ layers: [layer], ...view, bbox });
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage(image, 0, 0);
    return context?.getImageData(0, 0, 400, 400) ?? new ImageData(400, 400);
  };
  const click = async (i: number, j: number, layer = "all") => {
    const { answers } = await maps.getFeatureInfo({
      layers: [layer],
      ...view,
      i,
      j,
      infoFormat: "application/geo+json",
      featureCount: 9,
    });
    return answers
      .flatMap(({ content }) => (content as Found).features)
      .map(({ properties }) => properties.designator);
  };
  const designators = async (typeName = "all") =>
    (await features.getFeature({ typeName })).features.map(
      ({ properties }) => properties.designator,
    );
  return { worker, data, maps, features, settled, load, imageOf, click, designators };
}

const pixelsOf =
  ({ data, width }: ImageData): Pixels =>
  (x, y) =>
    Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

/** Draws a text as an application does that has nothing but the data. */
function drawAsOthers(
  context: OffscreenCanvasRenderingContext2D,
  { text, font, lineHeight, color, halo, spots, chosen = -1 }: LayerLabel,
  { crs, bbox, width, height, pixelRatio = 1 }: GetMapOptions,
): void {
  const spot = spots[chosen];
  if (spot === undefined) {
    return;
  }
  const [lng, lat] = spot.at;
  const { x, y } = projections(crs)?.project({ lat, lng }) ?? { x: lng, y: lat };
  const [west, south, east, north] = bbox;
  context.setTransform(
    pixelRatio,
    0,
    0,
    pixelRatio,
    ((x - west) / (east - west)) * width + spot.x * pixelRatio,
    ((north - y) / (north - south)) * height + spot.y * pixelRatio,
  );
  Object.assign(context, { font, textAlign: "center", textBaseline: "middle", fillStyle: color });
  Object.assign(context, { strokeStyle: halo?.color, lineWidth: halo?.width, lineJoin: "round" });
  const lines = text.split("\n");
  const top = (-(lines.length - 1) / 2) * lineHeight;
  lines.forEach((line, index) => context.strokeText(line, 0, top + index * lineHeight));
  lines.forEach((line, index) => context.fillText(line, 0, top + index * lineHeight));
}

/** How many pixels in a part of an image are drawn. */
function drawnIn(
  { data, width }: ImageData,
  [left, top, right, bottom]: BoundingBox = [0, 0, 400, 400],
): number {
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      count += (data[(y * width + x) * 4 + 3] ?? 0) > 60 ? 1 : 0;
    }
  }
  return count;
}

/** How many pixels in a part of an image have the color of the marks. */
function orangeIn(image: ImageData, [left, top, right, bottom]: BoundingBox = [0, 0, 400, 400]) {
  const pixel = pixelsOf(image);
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const [red = 0, green = 0, blue = 0, opacity = 0] = pixel(x, y);
      count += opacity > 100 && red > 150 && red - blue > 90 && red - green > 50 ? 1 : 0;
    }
  }
  return count;
}

describe("the AIXM plugin", () => {
  it("has edges and marks along the parallels on a map of the pole", async () => {
    const wide = [
      [-60, 60],
      [60, 60],
      [60, 75],
      [-60, 75],
      [-60, 60],
    ] as const;
    const { maps, settled } = await start({
      files: [
        fileOf(
          "a",
          airspace({ id: 1, designator: "D1", surface: ring(wide) }),
          renamed(1, "D2", { type: "Airspace" }),
        ),
      ],
      projections: plugin("projections"),
    });
    await settled();
    // 20 kilometers in a pixel, with the pole in the middle, and Greenwich below it.
    const bbox: BoundingBox = [-2e6, -2e6, 6e6, 6e6];
    const view = { layers: ["all"], crs: "EPSG:5041", bbox, width: 400, height: 400 };
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage((await maps.getMap(view)).image, 0, 0);
    const drawn = context?.getImageData(0, 0, 400, 400) ?? new ImageData(400, 400);
    // 60 degrees north is 170 pixels away. A straight line between the corners is 85 pixels below the pole.
    expect(orangeIn(drawn, [190, 365, 210, 376])).toBeGreaterThan(50);
    expect(orangeIn(drawn, [250, 278, 270, 292])).toBe(0);
    // The slanted lines are inside of it, next to the edge.
    expect(drawnIn(drawn, [150, 355, 250, 363])).toBeGreaterThan(50);
  });

  it("turns the course of a localizer with north", async () => {
    const localizer = memberOf({
      type: "Localizer",
      id: 1,
      slices: [
        {
          content: `<aixm:location>${point([90, 60])}</aixm:location>
            <aixm:trueBearing>90</aixm:trueBearing>`,
        },
      ],
    });
    const { maps, settled } = await start({
      files: [fileOf("a", localizer)],
      layers: [{ name: "all", maxScaleDenominators: { Localizer: Infinity } }],
      projections: plugin("projections"),
    });
    await settled();
    // It is in the middle, and north is to the left of it.
    const [x, y] = [5_405_881, 2_000_000];
    const bbox: BoundingBox = [x - 1e6, y - 1e6, x + 1e6, y + 1e6];
    const view = { layers: ["all"], crs: "EPSG:5041", bbox, width: 400, height: 400 };
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage((await maps.getMap(view)).image, 0, 0);
    const drawn = context?.getImageData(0, 0, 400, 400) ?? new ImageData(400, 400);
    // Aircraft come from the west, which is below.
    expect(drawnIn(drawn, [190, 215, 211, 250])).toBeGreaterThan(20);
    expect(drawnIn(drawn, [150, 150, 250, 190])).toBe(0);
    expect(drawnIn(drawn, [150, 190, 185, 211])).toBe(0);
  });

  it("draws and finds in the systems of the application", async () => {
    const { maps, settled } = await start({
      files: [fileOf("a", airspace({ id: 1, designator: "D1" }))],
      projections: plugin("projections"),
    });
    await settled();
    const view = { layers: ["all"], ...ARCTIC, width: 400, height: 400 };
    const { image } = await maps.getMap(view);
    const context = new OffscreenCanvas(400, 400).getContext("2d");
    context?.drawImage(image, 0, 0);
    const drawn = context?.getImageData(0, 0, 400, 400) ?? new ImageData(400, 400);
    // The edges of the airspace are at 5 degrees, which is about 100 pixels.
    expect(drawnIn(drawn, [90, 150, 110, 250])).toBeGreaterThan(50);
    expect(drawnIn(drawn, [0, 0, 60, 400])).toBe(0);
    const click = async (i: number, j: number) =>
      maps.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    // It has no filling, so it is found at its edge.
    expect((await click(100, 200)).answers[0]?.content).toMatchObject({
      features: [{ properties: { designator: "D1" } }],
    });
    expect((await click(20, 20)).answers).toEqual([]);
  });

  it("draws a navaid with its text, and finds it", async () => {
    const { settled, imageOf, click } = await start({
      files: [fileOf("a", navaid(1, "KAV", [0, 0]))],
    });
    expect(await settled()).toMatchObject([
      {
        file: "a",
        shown: true,
        status: { type: "loaded", features: 1, problems: 0, bbox: [0, 0, 0, 0] },
      },
    ]);
    const image = await imageOf();
    expect(drawnIn(image, [184, 184, 216, 216])).toBeGreaterThan(80);
    // The text is to the right.
    expect(drawnIn(image, [218, 190, 250, 210])).toBeGreaterThan(40);
    expect(drawnIn(image, [150, 150, 180, 250])).toBe(0);
    expect([await click(200, 200), await click(300, 300)]).toEqual([["KAV"], []]);
  });

  it.each([
    { crs: "EPSG:4326", bbox: NEAR, width: 400, height: 400 },
    { ...ARCTIC, width: 400, height: 400 },
    { crs: "EPSG:4326", bbox: [-3, -4, 7, 6], width: 800, height: 800, pixelRatio: 2 },
  ] as const)("leaves its texts to others, with all they need: %o", async (place) => {
    const { maps, settled } = await start({
      files: [
        fileOf(
          "a",
          airspace({ id: 1, designator: "EAD4" }),
          navaid(2, "KAV", [0, 0]),
          waypoint(3, "ALFAA", [0.2, 0.3]),
          waypoint(4, "BRAVO", [-0.3, 0.1]),
          waypoint(5, "CHARL", [3, 2]),
        ),
      ],
      projections: plugin("projections"),
    });
    await settled();
    const view = { layers: ["all"], ...place };
    const { width, height } = view;
    const drawn = async (labels: boolean) => {
      const context = new OffscreenCanvas(width, height).getContext("2d");
      context?.drawImage((await maps.getMap({ ...view, labels })).image, 0, 0);
      return { context, pixels: () => String(context?.getImageData(0, 0, width, height).data) };
    };
    const [whole, without] = [await drawn(true), await drawn(false)];
    expect(without.pixels()).not.toBe(whole.pixels());
    const { labels } = await maps.getLabels(view);
    expect(labels.map(({ text }) => text)).toEqual(expect.arrayContaining(["KAV", "CHARL"]));
    for (const label of labels) {
      if (without.context !== null) {
        drawAsOthers(without.context, label, view);
      }
    }
    expect(without.pixels() === whole.pixels()).toBe(true);
  });

  it("draws a danger area with slanted lines on its inside, and its text", async () => {
    const { settled, imageOf, click } = await start({
      files: [fileOf("a", airspace({ id: 1, designator: "EAD4" }))],
    });
    await settled();
    const image = await imageOf();
    // From 100 to 300: lines inside of the edge, and nothing outside.
    expect(drawnIn(image, [102, 140, 107, 260])).toBeGreaterThan(80);
    expect(drawnIn(image, [90, 140, 98, 260])).toBe(0);
    expect(drawnIn(image, [170, 170, 230, 230])).toBeGreaterThan(60);
    expect(await click(100, 200)).toEqual(["EAD4"]);
  });

  it("has edges that fit from image to image", async () => {
    const { settled, imageOf } = await start({
      files: [fileOf("a", airspace({ id: 1, designator: "", surface: ring(square(5)) }))],
    });
    await settled();
    const [whole, moved] = [await imageOf(), await imageOf("all", [-5, -10, 15, 10])];
    let different = 0;
    // The right side of the first is the left side of the second, 100 pixels further.
    for (let y = 95; y < 305; y += 1) {
      for (let x = 110; x < 390; x += 1) {
        const [a = 0, b = 0] = [pixelsOf(whole)(x, y)[3], pixelsOf(moved)(x - 100, y)[3]];
        different += Math.abs(a - b) > 40 ? 1 : 0;
      }
    }
    expect(different).toBe(0);
  });

  it("has the types of each layer, in WFS too", async () => {
    const { load, imageOf, designators, features } = await start({
      layers: [
        { name: "areas", title: "Airspaces", types: ["Airspace"] },
        { name: "points", types: ["Navaid", "DesignatedPoint"], maxScaleDenominators },
      ],
    });
    await load(
      fileOf("a", airspace({ id: 1, designator: "D1" }), navaid(2, "N1", [8, 8])),
      fileOf("b", waypoint(3, "P1", [-8, 8])),
    );
    expect([await designators("areas"), await designators("points")]).toEqual([
      ["D1"],
      ["N1", "P1"],
    ]);
    expect(drawnIn(await imageOf("areas"), [340, 20, 400, 60])).toBe(0);
    expect(drawnIn(await imageOf("points"), [340, 20, 400, 60])).toBeGreaterThan(40);
    const found = await features.getFeature({
      typeName: "areas",
      filter: { op: "<", field: "upperFeet", value: 6000 },
    });
    expect(found.features).toMatchObject([
      { properties: { type: "Airspace", kind: "D", lower: "GND", upper: "5000 FT MSL" } },
    ]);
  });

  it("applies a NOTAM of another file, and takes it back when it is hidden or removed", async () => {
    const { data, load, designators } = await start({
      files: [fileOf("country", navaid(1, "OLD", [0, 0]))],
    });
    await load(fileOf("notam", renamed(1, "NEW")));
    expect(await designators()).toEqual(["NEW"]);
    await data.request({ type: "show", file: "notam", shown: false });
    expect(await designators()).toEqual(["OLD"]);
    expect(await data.request({ type: "status" })).toMatchObject([
      { file: "country", shown: true },
      { file: "notam", shown: false },
    ]);
    await data.request({ type: "show", file: "notam", shown: true });
    expect(await designators()).toEqual(["NEW"]);
    await data.request({ type: "remove", file: "notam" });
    expect(await designators()).toEqual(["OLD"]);
    await data.request({ type: "remove", file: "country" });
    expect(await designators()).toEqual([]);
  });

  it("fills a point where reports are compulsory, also when the route comes later", async () => {
    const { load, imageOf } = await start({
      layers: [{ name: "all", types: ["DesignatedPoint"], maxScaleDenominators }],
    });
    await load(fileOf("points", waypoint(1, "", [0, 0])));
    // It is an outline with a light middle before.
    const redAt = async () => pixelsOf(await imageOf())(200, 202)[0];
    expect(await redAt()).toBeGreaterThan(200);
    await load(
      fileOf(
        "routes",
        segmentFrom(2, 1, [
          [0, 0],
          [5, 5],
        ]),
      ),
    );
    expect(await redAt()).toBeLessThan(100);
  });

  it("draws a VOR of a navaid once, but WFS has both", async () => {
    const withVor = navaid(1, "KAV", [0, 0]).replace(
      "<aixm:location>",
      `<aixm:navaidEquipment><aixm:NavaidComponent gml:id="c">
        <aixm:theNavaidEquipment xlink:href="urn:uuid:${uuidOf(2)}"/>
      </aixm:NavaidComponent></aixm:navaidEquipment><aixm:location>`,
    );
    const vor = memberOf({
      type: "VOR",
      id: 2,
      slices: [
        {
          content: `<aixm:designator>VOR</aixm:designator><aixm:location>
            <aixm:ElevatedPoint srsName="urn:ogc:def:crs:EPSG::4326" gml:id="p">
              <gml:pos>0 0</gml:pos></aixm:ElevatedPoint></aixm:location>`,
        },
      ],
    });
    const { settled, click, designators } = await start({ files: [fileOf("a", withVor, vor)] });
    await settled();
    expect([await click(200, 200), await designators()]).toEqual([["KAV"], ["KAV", "VOR"]]);
  });

  it("draws a type from its scale on, which an option changes", async () => {
    const obstacle = navaid(1, "", [0, 0])
      .replaceAll("aixm:Navaid", "aixm:DesignatedPoint")
      .replace("<aixm:type>VOR</aixm:type>", "")
      .replaceAll("ElevatedPoint", "Point");
    const { settled, imageOf, click } = await start({
      layers: [
        { name: "usual" },
        { name: "never", maxScaleDenominators: { DesignatedPoint: 1 } },
        { name: "always", maxScaleDenominators: { DesignatedPoint: Infinity } },
      ],
      files: [fileOf("a", obstacle)],
    });
    await settled();
    const close: BoundingBox = [-0.5, -0.5, 0.5, 0.5];
    expect(drawnIn(await imageOf("usual", close))).toBeGreaterThan(40);
    expect(drawnIn(await imageOf("usual"))).toBe(0);
    expect(drawnIn(await imageOf("always"))).toBeGreaterThan(40);
    expect(drawnIn(await imageOf("never", close))).toBe(0);
    expect([await click(200, 200, "usual"), await click(200, 200, "always")]).toEqual([[], [null]]);
  });

  it("shows the state at a date, and marks what is temporary", async () => {
    const [begin, end] = ["2030-01-01T00:00:00Z", "2030-02-01T00:00:00Z"];
    const { data, settled, designators, imageOf } = await start({
      layers: [
        { name: "all", maxScaleDenominators },
        { name: "plain", maxScaleDenominators, marksChanges: false },
      ],
      files: [
        fileOf("a", navaid(1, "OLD", [0, 0]), airspace({ id: 2, designator: "A" })),
        fileOf("b", renamed(1, "NEW", { begin, end })),
        fileOf("c", renamed(2, "B", { begin, end, type: "Airspace" })),
      ],
      date: new Date("2030-01-15T00:00:00Z"),
    });
    await settled();
    expect(await designators()).toEqual(["NEW", "B"]);
    // The ring around the symbol, and the band along the area.
    const parts: readonly BoundingBox[] = [
      [180, 180, 220, 220],
      [96, 150, 104, 250],
    ];
    const marked = async (layer?: string) => {
      const image = await imageOf(layer);
      return parts.map((part) => orangeIn(image, part) > 40);
    };
    expect([await marked(), await marked("plain")]).toEqual([
      [true, true],
      [false, false],
    ]);
    await data.request({ type: "date", date: new Date(end) });
    expect([await designators(), await marked()]).toEqual([
      ["OLD", "A"],
      [false, false],
    ]);
    await data.request({ type: "date", date: new Date(begin) });
    expect(await designators()).toEqual(["NEW", "B"]);
    await data.request({ type: "date" });
    expect(await designators()).toEqual(["OLD", "A"]);
    await expect(data.request({ type: "date", date: new Date("x") })).rejects.toThrow("not valid");
  });

  it("changes by itself when something begins, but not at a date that was chosen", async () => {
    const files = [fileOf("a", navaid(1, "OLD", [0, 0]))];
    const [live, fixed] = await Promise.all([start({ files }), start({ files, date: new Date() })]);
    await Promise.all([live.settled(), fixed.settled()]);
    // Only now, since a busy computer can need seconds for all of that.
    const begin = new Date(Date.now() + 4000);
    const change = fileOf("b", renamed(1, "NEW", { begin: begin.toISOString() }));
    await Promise.all([live.load(change), fixed.load(change)]);
    expect(await live.designators()).toEqual(["OLD"]);
    await vi.waitFor(async () => expect(await live.designators()).toEqual(["NEW"]), {
      timeout: 10_000,
    });
    expect(Date.now()).toBeGreaterThanOrEqual(begin.getTime());
    expect(await fixed.designators()).toEqual(["OLD"]);
  });

  it("marks a navaid when only its equipment has changed", async () => {
    const withVor = navaid(1, "KAV", [0, 0]).replace(
      "<aixm:location>",
      `<aixm:navaidEquipment><aixm:NavaidComponent gml:id="c">
        <aixm:theNavaidEquipment xlink:href="urn:uuid:${uuidOf(2)}"/>
      </aixm:NavaidComponent></aixm:navaidEquipment><aixm:location>`,
    );
    const vor = navaid(2, "VOR", [0, 0])
      .replaceAll("aixm:Navaid", "aixm:VOR")
      .replace("<aixm:type>VOR</aixm:type>", "");
    const { load, imageOf } = await start({
      layers: [{ name: "all", maxScaleDenominators: { Navaid: Infinity, VOR: Infinity } }],
    });
    await load(fileOf("a", withVor, vor));
    expect(orangeIn(await imageOf())).toBe(0);
    await load(fileOf("b", renamed(2, "OUT", { type: "VOR" })));
    expect(orangeIn(await imageOf())).toBeGreaterThan(40);
  });

  it("marks a runway that is closed, and says by what", async () => {
    const { load, imageOf, click, features } = await start({
      layers: [{ name: "all", maxScaleDenominators: { RunwayElement: Infinity } }],
    });
    await load(
      fileOf(
        "a",
        placeless("Runway", 1, "09/27"),
        placeless("RunwayDirection", 2, "09", linkTo("usedRunway", 1)),
        element("RunwayElement", 3, linkTo("associatedRunway", 1), 5),
      ),
    );
    expect(orangeIn(await imageOf())).toBe(0);
    await load(fileOf("b", renamed(2, "09X", { type: "RunwayDirection" })));
    expect(orangeIn(await imageOf())).toBeGreaterThan(400);
    expect(await click(200, 200)).toHaveLength(1);
    const found = await features.getFeature({ typeName: "all" });
    expect(
      found.features.map(({ properties }) => [properties.isChanged, properties.changedBy]),
    ).toEqual([
      [false, null],
      [true, null],
      [false, uuidOf(2)],
    ]);
  });

  it("has the colors of a layer", async () => {
    const { settled, imageOf } = await start({
      layers: [{ name: "all", colors: { lines: "#ff0000" } }],
      files: [fileOf("a", airspace({ id: 1, designator: "D" }))],
    });
    await settled();
    expect(pixelsOf(await imageOf())(100, 200).slice(0, 3)).toEqual([255, 0, 0]);
  });

  it("has a legend with what a layer draws at a scale", async () => {
    const { maps } = await start({
      layers: [
        { name: "all" },
        { name: "areas", types: ["Airspace"], colors: { lines: "#ff0000" }, marksChanges: false },
        { name: "aprons", types: ["TaxiwayElement", "ApronElement"] },
        { name: "nothing", types: ["Runway"] },
      ],
    });
    const legendOf = async (layer: string, scaleDenominator?: number) => {
      const { entries } = await maps.getLegendGraphic({
        layer,
        output: "entries",
        width: 48,
        height: 48,
        pixelRatio: 2,
        ...(scaleDenominator !== undefined && { scale: scaleDenominator }),
      });
      return entries.map(({ title, image }) => {
        const context = new OffscreenCanvas(48, 48).getContext("2d");
        context?.drawImage(image, 0, 0);
        const drawn = context?.getImageData(0, 0, 48, 48) ?? new ImageData(48, 48);
        return { title, count: drawnIn(drawn, [0, 0, 48, 48]), pixel: pixelsOf(drawn) };
      });
    };
    const all = await legendOf("all");
    const titles = all.map(({ title }) => title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Control zone",
        "Route segment",
        "VOR/DME",
        "Obstacle",
        "Holding pattern",
      ]),
    );
    expect(all.filter(({ count }) => count < 30)).toEqual([]);
    expect(titles.at(-1)).toContain("NOTAM");

    const far = (await legendOf("all", 8_000_000)).map(({ title }) => title);
    expect(far).toContain("VOR/DME");
    expect(far).not.toContain("Runway");

    const areas = await legendOf("areas");
    expect(areas.every(({ title }) => !title?.includes("NOTAM"))).toBe(true);
    expect(areas[0]?.pixel(24, 3).slice(0, 3)).toEqual([255, 0, 0]);
    expect((await legendOf("aprons")).map(({ title }) => title)).toEqual([
      "Taxiway, apron",
      expect.stringContaining("NOTAM"),
    ]);
    expect(await legendOf("nothing")).toEqual([]);
  });

  it("says why a file cannot be loaded, and keeps the others", async () => {
    const { load, designators } = await start({ files: [fileOf("a", navaid(1, "A", [0, 0]))] });
    const all = await load(
      { id: "kml", data: new Blob(["<kml/>"]) },
      { id: "gone", data: new URL("/gone.xml", here).href },
    );
    expect(all.map(({ status }) => status)).toMatchObject([
      { type: "loaded" },
      { type: "failed", features: 0, message: expect.stringContaining("AIXMBasicMessage") },
      { type: "failed", message: expect.any(String) },
    ]);
    expect(await designators()).toEqual(["A"]);
  });

  it("rejects what cannot be right", async () => {
    const { data } = await start({ files: [fileOf("a", navaid(1, "A", [0, 0]))] });
    const again = data.request({ type: "load", files: [fileOf("b"), fileOf("a")] });
    await expect(again).rejects.toMatchObject({
      code: "PluginFailed",
      message: 'There is a file "a" already',
    });
    await expect(
      data.request({ type: "load", files: [{ id: "c", data: "relative.xml" }] }),
    ).rejects.toThrow("not a complete address");
    await expect(data.request({ type: "remove", file: "b" })).rejects.toMatchObject({
      code: "PluginFailed",
      message: 'There is no file "b"',
    });
    await expect(start({ layers: [{ name: "x" }, { name: "x" }] })).rejects.toThrow(
      'There is a layer "x" already',
    );
  });

  it("loads from other sites with a fetcher", async () => {
    const { settled, designators } = await start({
      fetcher: plugin("fetcher"),
      files: [{ id: "far", data: "https://other.example/there.xml" }],
    });
    await settled();
    expect(await designators()).toEqual(["FAR"]);
  });

  it("tells how far the files are, and has types for it", async () => {
    const { data, load } = await start();
    const heard: string[] = [];
    data.on("message", (event) => {
      heard.push(`${event.file} ${event.status.type}`);
    });
    await load(fileOf("a", navaid(1, "A", [0, 0])));
    await vi.waitFor(() => expect(heard).toContain("a loaded"));
    expectTypeOf<AixmContract["requests"]["show"]["message"]>().toEqualTypeOf<{
      readonly file: string;
      readonly shown: boolean;
    }>();
  });
});
