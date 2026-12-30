import { type BoundingBox, MapWorker } from "@map-worker/core";
import {
  kml,
  type KmlContract,
  type KmlLayer,
  type KmlOptions,
  type KmlStatus,
} from "@map-worker/kml";
import { strToU8, zipSync } from "fflate";
import { Proj4Projection } from "@mapez/mapi-proj4";
import { pixelsOf as placesOf, projectionFrom } from "@map-worker/toolkit/drawing";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { xyz } from "@map-worker/xyz";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import module from "./plugins/projections.ts";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("./plugins/entry.ts", here).href;
const DEGREE = 20037508.342789244 / 180;

async function start(sources: readonly KmlLayer[] = [], more: Partial<KmlOptions> = {}) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const plugged = await worker.use(kml({ url, layers: sources, ...more }));
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(plugged);
  await features.addLayers(plugged);
  const layers: string[] = sources.map(({ name }) => name);
  const nodes = async (node = 0) =>
    (await plugged.request({ type: "nodes", layer: layers[0] ?? "", node, limit: 100 })).nodes;
  const loaded = async (layer: string) => {
    let status: KmlStatus = { type: "loading", bytes: 0 };
    await vi.waitFor(
      async () => {
        status = await plugged.request({ type: "status", layer });
        expect(status.type).not.toBe("loading");
      },
      { timeout: 20_000 },
    );
    return status;
  };
  const load = async (content: BlobPart, name = "test") => {
    await plugged.request({ type: "load", layers: [{ name, data: new Blob([content]) }] });
    layers.push(name);
    return loaded(name);
  };
  const picture = async (bbox: BoundingBox, size = 20, crs = "EPSG:3857") => {
    const { image } = await maps.getMap({ layers, crs, bbox, width: size, height: size });
    return pixelsOf(image);
  };
  const pixel = async () => (await picture([-DEGREE, -DEGREE, DEGREE, DEGREE]))(10, 10);
  const remove = async (layer: string) => {
    layers.splice(layers.indexOf(layer), 1);
    await plugged.request({ type: "remove", layer });
  };
  return {
    worker,
    kml: plugged,
    maps,
    features,
    nodes,
    loaded,
    load,
    pixel,
    picture,
    remove,
    layers: () => layers,
  };
}

function pixelsOf(image: ImageBitmap) {
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
  context?.drawImage(image, 0, 0);
  return (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
}

const square = (name: string): string =>
  `<Placemark><name>${name}</name><styleUrl>#red</styleUrl><Polygon><outerBoundaryIs><LinearRing>
  <coordinates>-1,-1 1,-1 1,1 -1,1 -1,-1</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const house = (name: string, floors: number): string =>
  square(name).replace(
    "<Polygon>",
    `<ExtendedData><SchemaData schemaUrl="#s"><SimpleData name="floors">${floors}</SimpleData>
    </SchemaData></ExtendedData><Polygon>`,
  );
const kmlOf = (content: string): string => `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Style id="red"><PolyStyle><color>ff0000ff</color></PolyStyle></Style>${content}</Document></kml>`;

/** The map of the north pole, around the longitude and latitude 0, where north is up. */
const ARCTIC = {
  crs: "EPSG:5041",
  bbox: [2e6 - 440_000, -10_637_318 - 440_000, 2e6 + 440_000, -10_637_318 + 440_000],
} as const;
const near: BoundingBox = [-DEGREE, -DEGREE, DEGREE, DEGREE];
const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const WHITE = [255, 255, 255, 255];
const NOTHING = [0, 0, 0, 0];

/** A link that is active once its region has some size on the map. */
const linkFrom = (name: string, least: number): string =>
  `<NetworkLink><name>${name}</name><Region><LatLonAltBox><north>1</north><south>-1</south>
      <east>1</east><west>-1</west></LatLonAltBox><Lod><minLodPixels>${least}</minLodPixels></Lod>
      </Region><Link><href>${name}.kml</href></Link></NetworkLink>`;

describe("the KML plugin", () => {
  it("draws and finds in the systems of the application", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    const { maps, load, picture, layers } = await start([], { projections });
    await load(kmlOf(square("one")));
    const at = await picture(ARCTIC.bbox, 20, ARCTIC.crs);
    expect(at(10, 10)).toEqual(RED);
    expect(at(1, 1)).toEqual(NOTHING);
    const view = { ...ARCTIC, layers: layers(), width: 20, height: 20 };
    const click = async (i: number, j: number) =>
      maps.getFeatureInfo({ ...view, i, j, infoFormat: "application/geo+json" });
    expect((await click(10, 10)).answers[0]?.content).toMatchObject({
      features: [{ properties: { name: "one" } }],
    });
    expect((await click(1, 1)).answers).toEqual([]);
  });

  it("says where a change is on each map that was drawn", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    const { kml: plugin, maps, load, nodes, picture } = await start([], { projections });
    await load(kmlOf(square("one")));
    const both = async () => [
      (await picture(near))(10, 10),
      (await picture(ARCTIC.bbox, 20, ARCTIC.crs))(10, 10),
    ];
    expect(await both()).toEqual([RED, RED]);
    const outdated = vi.fn();
    maps.on("outdated", outdated);
    const [one] = await nodes();
    await plugin.request({ type: "show", layer: "test", node: one?.node ?? -1, shown: false });
    expect(await both()).toEqual([NOTHING, NOTHING]);
    expect(outdated).toHaveBeenCalledExactlyOnceWith({
      layer: "test",
      areas: ["EPSG:3857", "EPSG:5041"].map((crs) => ({ crs, bbox: expect.any(Array) })),
    });
  });

  it("draws a file, hides what is not shown, and finds what is clicked", async () => {
    const { kml: plugin, maps, features, nodes, load, pixel, layers } = await start();
    expect(await load(kmlOf(square("one")))).toMatchObject({
      type: "loaded",
      features: 1,
      problems: 0,
      missingStyles: 0,
      bbox: [-1, -1, 1, 1],
    });
    expect(await pixel()).toEqual(RED);
    const [one, ...others] = await nodes();
    expect(others).toEqual([]);
    expect(one).toMatchObject({ name: "one", kind: "area", shown: "all", children: 0, shapes: 1 });
    const { node = 0 } = one ?? {};

    const page = await features.getFeature({ typeName: "test" });
    expect(page.features[0]?.properties).toMatchObject({ name: "one", node });
    const click = {
      layers: layers(),
      crs: "EPSG:3857",
      bbox: near,
      width: 20,
      height: 20,
      i: 10,
      j: 10,
      infoFormat: "application/geo+json",
    } as const;
    expect((await maps.getFeatureInfo(click)).answers[0]?.content).toMatchObject({
      features: [{ properties: { node } }],
    });
    expect(await plugin.request({ type: "place", layer: "test", node })).toEqual({
      ids: [page.features[0]?.id],
      bbox: [-1, -1, 1, 1],
    });

    await plugin.request({ type: "show", layer: "test", node, shown: false });
    expect(await pixel()).toEqual(NOTHING);
    expect((await maps.getFeatureInfo(click)).answers).toEqual([]);
    await plugin.request({ type: "show", layer: "test", node: 0, shown: true });
    expect(await pixel()).toEqual(RED);
  });

  it("lets WFS look for a value of the extended data, with its type", async () => {
    const { features, load } = await start();
    const schema = `<Schema id="s" name="s"><SimpleField type="int" name="floors"/></Schema>`;
    await load(kmlOf(schema + house("low", 9) + house("high", 10)));
    const { features: found } = await features.getFeature({
      typeName: "test",
      filter: { op: ">", field: "floors", value: 9 },
    });
    expect(found.map(({ properties }) => properties)).toMatchObject([{ name: "high", floors: 10 }]);
  });

  it("begins with layers, also from the address of the page", async () => {
    const data = URL.createObjectURL(new Blob([kmlOf(square("one"))]));
    onTestFinished(() => URL.revokeObjectURL(data));
    const server = await start([
      { name: "a", title: "First", data },
      { name: "b", data: new Blob([kmlOf(square("two"))]) },
      { name: "c", data: "/not-there.kml?import" },
    ]);
    const types = await Promise.all(
      ["a", "b", "c"].map(async (name) => (await server.loaded(name)).type),
    );
    expect(types).toEqual(["loaded", "loaded", "failed"]);
    expect(await server.pixel()).toEqual(RED);
    const { parent } = await server.kml.request({ type: "nodes", layer: "a", node: 0, limit: 0 });
    expect(parent).toMatchObject({ node: 0, name: "First", kind: "file", children: 1 });
  });

  it("gives no more of a file than what is asked for", async () => {
    const received: string[] = [];
    const { kml: plugin, load } = await start();
    plugin.on("message", (event) => received.push(JSON.stringify(event)));
    const many = Array.from({ length: 20_000 }, (_, index) => square(`p${index}`)).join("");
    await load(kmlOf(`<Folder><name>Many</name><open>1</open>${many}</Folder>`));
    const answer = await plugin.request({
      type: "nodes",
      layer: "test",
      node: 1,
      offset: 10_000,
      limit: 20,
    });
    expect(answer.parent).toMatchObject({ name: "Many", open: true, children: 20_000 });
    expect(answer.nodes.map(({ name }) => name)).toEqual(
      Array.from({ length: 20 }, (_, index) => `p${10_000 + index}`),
    );
    // The events say how far the file is, but not what is in it.
    expect(received.length).toBeGreaterThan(1);
    expect(Math.max(...received.map((text) => text.length))).toBeLessThan(300);
    expect(received.at(-1)).toContain('"loaded"');
  });

  it("takes files away, and their layers with them", async () => {
    const { maps, features, load, remove, pixel, kml: plugin } = await start();
    await load(kmlOf(square("one")), "a");
    await load(kmlOf(""), "b");
    await remove("a");
    expect(await pixel()).toEqual(NOTHING);
    await expect(features.getFeature({ typeName: "a" })).rejects.toThrow();
    await expect(
      maps.getMap({ layers: ["a"], crs: "EPSG:3857", bbox: near, width: 9, height: 9 }),
    ).rejects.toMatchObject({ code: "LayerNotDefined" });
    await expect(plugin.request({ type: "status", layer: "a" })).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
    // The name can be used again.
    await load(kmlOf(square("one")), "a");
    expect(await pixel()).toEqual(RED);
  });

  it("refuses a name that is taken, and an address that is not complete", async () => {
    const { kml: plugin, load, pixel } = await start();
    await load(kmlOf(square("one")));
    const again = { name: "test", data: new Blob([kmlOf("")]) };
    const other = { name: "other", data: new Blob([kmlOf("")]) };
    // All of a list are added, or none.
    await expect(plugin.request({ type: "load", layers: [other, again] })).rejects.toMatchObject({
      code: "DuplicateLayer",
      message: 'There is a layer "test" already',
      layer: "test",
    });
    const relative = { name: "third", data: "/a.kml" };
    await expect(plugin.request({ type: "load", layers: [other, relative] })).rejects.toThrow(
      /not a complete address/,
    );
    for (const layer of ["other", "third"]) {
      await expect(plugin.request({ type: "status", layer })).rejects.toMatchObject({
        code: "LayerNotDefined",
        message: `There is no layer "${layer}"`,
      });
    }
    expect(await pixel()).toEqual(RED);
  });

  it("adds none of a list when another plugin has one of the names", async () => {
    const { worker, kml: plugin } = await start();
    const data = new Blob([kmlOf("")]);
    await worker.use(kml({ url, layers: [{ name: "taken", data }] }));
    const layers = ["new", "taken"].map((name) => ({ name, data }));
    await expect(plugin.request({ type: "load", layers })).rejects.toMatchObject({
      code: "DuplicateLayer",
    });
    await expect(plugin.request({ type: "status", layer: "new" })).rejects.toMatchObject({
      code: "LayerNotDefined",
    });
    expect(await plugin.request({ type: "load", layers: [{ name: "new", data }] })).toBeUndefined();
  });

  it("has a limit for the size of a file", async () => {
    const { load } = await start([], { maxBytes: 100 });
    expect(await load(kmlOf(square("one")))).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/more than 100 bytes.*maxBytes/),
      features: 0,
    });
  });

  it("gives an error for a node that is not there", async () => {
    const { nodes, load } = await start();
    await load(kmlOf(""));
    await expect(nodes(99)).rejects.toThrow(/no node 99/);
  });

  it("draws tiles for XYZ as well", async () => {
    const { worker, kml: plugin, load } = await start();
    await load(kmlOf(square("one")));
    const tiles = await worker.addProtocol(xyz());
    await tiles.addLayers(plugin);
    // Its lower right corner is at 0 degrees.
    const at = pixelsOf(await tiles.getTile({ layer: "test", z: 6, x: 31, y: 31 }));
    expect([at(250, 250), at(100, 100)]).toEqual([RED, NOTHING]);
  });

  it("loads from other sites with a module of the application", async () => {
    const data = "https://nobody.example/a.kml";
    // Its address can be one of the page.
    const fetcher = new URL("./plugins/fetcher.ts", here).pathname;
    const { kml: plugin, nodes, loaded } = await start([{ name: "far", data }], { fetcher });
    expect(await loaded("far")).toMatchObject({ type: "loaded" });
    expect((await nodes())[0]?.name).toBe(data);
    const proxy = "https://a.example/?url={url}";
    await expect(plugin.request({ type: "proxy", proxy })).rejects.toThrow(/proxy.*fetcher/);
  });

  it("draws a linked file once it is shown, and says so", async () => {
    const link = `<NetworkLink><name>more</name><visibility>0</visibility>
      <Link><href>more.kml</href></Link></NetworkLink>`;
    const { kml: plugin, nodes, load, pixel } = await start();
    const events: string[] = [];
    plugin.on("message", ({ type }) => events.push(type));
    await load(
      new Uint8Array(
        zipSync({ "doc.kml": strToU8(kmlOf(link)), "more.kml": strToU8(kmlOf(square("one"))) }),
      ),
    );
    expect(await pixel()).toEqual(NOTHING);
    const [more] = await nodes();
    expect(more).toMatchObject({ name: "more", link: { type: "waiting" }, shown: "off" });
    const { node = 0 } = more ?? {};
    await plugin.request({ type: "show", layer: "test", node, shown: true });
    await vi.waitFor(async () => expect(await pixel()).toEqual(RED));
    expect(events).toContain("links");
    expect((await nodes())[0]).toMatchObject({ link: { type: "loaded" }, children: 1 });
    expect(await plugin.request({ type: "status", layer: "test" })).toMatchObject({
      type: "loaded",
      bbox: [-1, -1, 1, 1],
    });
  });

  it("loads and draws the files of links whose regions are large enough on the map", async () => {
    const { kml: plugin, maps, nodes, load, picture } = await start();
    const loaded = await load(
      new Uint8Array(
        zipSync({
          "doc.kml": strToU8(kmlOf(linkFrom("far", 10))),
          "far.kml": strToU8(kmlOf(square("one") + linkFrom("near", 40))),
          "near.kml": strToU8(kmlOf(square("two")).replace("ff0000ff", "ffff0000")),
        }),
      ),
    );
    // The map can go there before anything is loaded.
    expect(loaded).toMatchObject({ bbox: [-1, -1, 1, 1] });
    const wide = near.map((side) => side * 10) as unknown as BoundingBox;
    expect((await picture(wide))(10, 10)).toEqual(NOTHING);
    expect((await nodes())[0]).toMatchObject({ link: { type: "waiting" }, shown: "all" });

    let changes = 0;
    maps.on("outdated", () => {
      changes += 1;
    });
    // An image asks for the file, and the map hears when there is another one.
    await picture(near);
    await vi.waitFor(() => expect(changes).toBeGreaterThan(0));
    await vi.waitFor(async () => expect((await picture(near))(10, 10)).toEqual(RED));
    const [far] = await nodes();
    const { nodes: inside } = await plugin.request({
      type: "nodes",
      layer: "test",
      node: far?.node ?? -1,
      limit: 9,
    });
    expect(inside).toMatchObject([{ name: "one" }, { name: "near", link: { type: "waiting" } }]);

    await vi.waitFor(async () => expect((await picture(near, 40))(20, 20)).toEqual(BLUE));
    expect((await picture(near))(10, 10)).toEqual(RED);
    expect((await picture(wide))(10, 10)).toEqual(NOTHING);
  });

  it("does not follow links when they are turned off", async () => {
    const link = `<NetworkLink><name>more</name><Link><href>/a.kml</href></Link></NetworkLink>`;
    const { nodes, load } = await start([], { networkLinks: false });
    await load(kmlOf(link));
    const [more] = await nodes();
    expect(more).toMatchObject({ kind: "other" });
    expect(more).not.toHaveProperty("link");
  });

  it.each([
    ["both ways to load", { proxy: "/proxy?url={url}", fetcher: "/a.js" }, /proxy.*fetcher/],
    ["a proxy without a place for the link", { proxy: "https://a.example/" }, /needs \{url\}/],
    [
      "a module that has no function",
      { fetcher: new URL("./plugins/no-fetcher.ts", here) },
      /default export/,
    ],
  ])("is not added with %s", async (_what, more, message) => {
    await expect(start([], more)).rejects.toThrow(message);
  });
});

/** An image with a color in each quarter: red and green above blue and white. */
async function quarters(size = 100): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  const half = size / 2;
  for (const [color, x, y] of [
    ["#ff0000", 0, 0],
    ["#00ff00", half, 0],
    ["#0000ff", 0, half],
    ["#ffffff", half, half],
  ] as const) {
    if (context !== null) {
      context.fillStyle = color;
      context.fillRect(x, y, half, half);
    }
  }
  return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
}

const box = (west: number, south: number, east: number, north: number, rotation = 0): string =>
  `<LatLonBox><north>${north}</north><south>${south}</south><east>${east}</east><west>${west}</west>
  <rotation>${rotation}</rotation></LatLonBox>`;
const overlayOf = (place: string, more = "", href = "files/a.png"): string =>
  `<GroundOverlay><name>image</name>${more}<Icon><href>${href}</href></Icon>${place}</GroundOverlay>`;
const gxKml = (content: string): string =>
  `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>
  <Style id="red"><PolyStyle><color>ff0000ff</color></PolyStyle></Style>${content}</Document></kml>`;
const kmzOf = async (content: string): Promise<BlobPart> =>
  new Uint8Array(zipSync({ "doc.kml": strToU8(gxKml(content)), "files/a.png": await quarters() }));

/** Which of the colors is at least half there, also when it is half transparent. */
const brightest = (color: readonly number[]): readonly boolean[] =>
  color.slice(0, 3).map((value) => value > 128);

const mercator = (latitude: number): number =>
  6_378_137 * Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));

describe("ground overlays", () => {
  type Pixels = Awaited<ReturnType<Awaited<ReturnType<typeof start>>["picture"]>>;
  /** The image is loaded when it is first drawn, and then drawn again. */
  const drawn = async (picture: () => Promise<Pixels>, [x, y]: readonly [number, number]) => {
    await vi.waitFor(async () => expect((await picture())(x, y)).not.toEqual(NOTHING), {
      timeout: 10_000,
    });
    return picture();
  };

  it("draws an image over 180 degrees once, and past them as well", async () => {
    const { load, picture } = await start();
    await load(await kmzOf(overlayOf(box(178, -1, -178, 1), "<color>80ffffff</color>")));
    const view = (west: number) => async () =>
      picture([west * DEGREE, -2 * DEGREE, (west + 8) * DEGREE, 2 * DEGREE], 40);
    // From 10 to 30 of the 40 pixels, with another color in each half.
    const across = await drawn(view(176), [15, 15]);
    expect(across(5, 15)).toEqual(NOTHING);
    for (const [x, color] of [
      [15, RED],
      [25, GREEN],
    ] as const) {
      const [red = 0, green = 0, , opacity = 0] = across(x, 15);
      expect(red > green).toBe(color === RED);
      expect(Math.abs(opacity - 128)).toBeLessThan(3);
    }
    const past = await view(181)();
    expect(Math.abs((past(2, 15)[3] ?? 0) - 128)).toBeLessThan(3);
    expect(past(10, 15)).toEqual(NOTHING);
  });

  it("draws the image of a KMZ under the shapes, and hides it", async () => {
    const { kml: plugin, nodes, load, picture } = await start();
    await load(
      await kmzOf(square("over it").replaceAll("1", "0.2") + overlayOf(box(-1, -1, 1, 1))),
    );
    const at = await drawn(() => picture(near, 40), [5, 5]);
    expect([at(5, 5), at(34, 5), at(5, 34), at(34, 34)]).toEqual([RED, GREEN, BLUE, WHITE]);
    const { node = 0, kind } = (await nodes())[1] ?? {};
    expect(kind).toBe("overlay");
    await plugin.request({ type: "show", layer: "test", node, shown: false });
    expect((await picture(near, 40))(5, 5)).toEqual(NOTHING);
  });

  it("puts each row of a tall image where it belongs in web mercator", async () => {
    const { load, picture } = await start();
    await load(await kmzOf(overlayOf(box(-40, 0, 40, 80))));
    const top = mercator(80);
    const view: BoundingBox = [-40 * DEGREE, 0, 40 * DEGREE, top];
    const at = await drawn(() => picture(view, 200), [50, 190]);
    // The middle of the image is at 40 degrees, which is far below the middle of the map.
    const middle = Math.round((1 - mercator(40) / top) * 200);
    expect(middle).toBeGreaterThan(130);
    expect(at(50, middle - 4)).toEqual(RED);
    expect(at(50, middle + 4)).toEqual(BLUE);
    const degrees = await picture([-40, 0, 40, 80], 200, "EPSG:4326");
    expect([degrees(50, 96), degrees(50, 104)]).toEqual([RED, BLUE]);
  });

  it("turns an image counterclockwise, and draws one between four corners", async () => {
    const { load, picture, remove } = await start();
    await load(await kmzOf(overlayOf(box(-1, -1, 1, 1, 90))));
    const turned = await drawn(() => picture(near, 40), [5, 5]);
    // Red goes from the upper left to the lower left.
    expect([turned(5, 5), turned(34, 5), turned(5, 34), turned(34, 34)]).toEqual([
      GREEN,
      WHITE,
      RED,
      BLUE,
    ]);
    await remove("test");
    // Half as wide above as below.
    const quad = "-1,-1 1,-1 0.5,1 -0.5,1";
    await load(
      await kmzOf(overlayOf(`<gx:LatLonQuad><coordinates>${quad}</coordinates></gx:LatLonQuad>`)),
    );
    const bent = await drawn(() => picture(near, 400), [180, 100]);
    expect(bent(60, 20)).toEqual(NOTHING);
    expect([bent(130, 20), bent(270, 20)]).toEqual([RED, GREEN]);
    expect([bent(20, 390), bent(380, 390)]).toEqual([BLUE, WHITE]);
    // There are no gaps between the parts that it is drawn in.
    for (let y = 230; y < 390; y += 1) {
      expect(bent(150, y)).toEqual(BLUE);
    }
  });

  it("draws over the antimeridian, far zoomed in, and half transparent", async () => {
    const { load, picture } = await start();
    await load(
      await kmzOf(
        overlayOf(box(179, -1, -179, 1), "<color>80ffffff</color>") +
          overlayOf(box(-90, 0, 90, 80)),
      ),
    );
    const west = await drawn(() => picture([178 * DEGREE, -DEGREE, 180 * DEGREE, DEGREE]), [15, 5]);
    const [r, g, b, a = 0] = west(15, 5);
    expect([r, g, b]).toEqual([255, 0, 0]);
    expect(Math.abs(a - 128)).toBeLessThan(3);
    expect(west(5, 5)).toEqual(NOTHING);
    const east = await picture([-180 * DEGREE, -DEGREE, -178 * DEGREE, DEGREE]);
    expect(east(5, 5).slice(0, 3)).toEqual([0, 255, 0]);
    // The middle of the large one, at 10 cm for each pixel.
    const y = mercator(40);
    const close = await drawn(() => picture([-1, y - 1, 1, y + 1]), [3, 3]);
    expect(close(3, 3)[3]).toBe(255);
  });

  describe("on maps where north is not up", () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    /** 4,000 kilometers around the north pole, with Greenwich below it. */
    const arctic: BoundingBox = [-2e6, -2e6, 6e6, 6e6];
    const translucent = "<color>80ffffff</color>";

    /** Gives the color at a longitude and latitude, once the image is there at the first of them. */
    async function drawnOn(
      content: string,
      first: readonly [number, number],
      { bbox = arctic, crs = "EPSG:5041", size = 200 } = {},
    ) {
      const own = module(crs);
      if (own === undefined) {
        throw new Error(`"${crs}" is not known`);
      }
      const projection = projectionFrom(own);
      const view = { crs, projection, bbox, width: size, height: size, pixelRatio: 1 };
      const toPixel = placesOf(view);
      const pixelAt = ([longitude, latitude]: readonly [number, number]) => {
        const [x, y] = toPixel(longitude, latitude);
        return [Math.floor(x), Math.floor(y)] as const;
      };
      const { load, picture } = await start([], { projections });
      await load(await kmzOf(content));
      const at = await drawn(() => picture(bbox, size, crs), pixelAt(first));
      return (longitude: number, latitude: number) => at(...pixelAt([longitude, latitude]));
    }

    it("puts each part of an image where it belongs", async () => {
      const at = await drawnOn(overlayOf(box(-60, 60, 60, 80)), [-30, 75]);
      expect([at(-30, 75), at(30, 75), at(-30, 65), at(30, 65)]).toEqual([RED, GREEN, BLUE, WHITE]);
      expect([at(-58, 79), at(58, 79), at(-58, 61), at(58, 61)]).toEqual([RED, GREEN, BLUE, WHITE]);
      // The middle of the lower edge is far below its corners, and that of the upper one as well.
      expect([at(-2, 61), at(2, 61), at(-2, 79), at(2, 79)]).toEqual([BLUE, WHITE, RED, GREEN]);
      expect([at(0, 59), at(0, 81), at(62, 70), at(-62, 70), at(180, 70)]).toEqual(
        Array.from({ length: 5 }, () => NOTHING),
      );
    });

    it("is even when it is half transparent, also around the pole and at 180 degrees", async () => {
      const at = await drawnOn(overlayOf(box(-180, 60, 180, 90), translucent), [10, 80]);
      const opacities: number[] = [at(0, 90)[3] ?? 0];
      for (let latitude = 61; latitude < 90; latitude += 1) {
        for (let longitude = 0; longitude < 360; longitude += longitude < 170 ? 3 : 0.5) {
          opacities.push(at(longitude, latitude)[3] ?? 0);
        }
      }
      expect(Math.min(...opacities)).toBeGreaterThan(125);
      expect(Math.max(...opacities)).toBeLessThan(131);
      expect([at(-90, 80), at(90, 80), at(-90, 65), at(90, 65)].map(brightest)).toEqual(
        [RED, GREEN, BLUE, WHITE].map(brightest),
      );
    });

    it("draws over 180 degrees, turned, and with a color only", async () => {
      const over = await drawnOn(overlayOf(box(160, 60, -160, 80)), [170, 75]);
      expect([over(170, 75), over(-170, 75), over(170, 65), over(-170, 65)]).toEqual([
        RED,
        GREEN,
        BLUE,
        WHITE,
      ]);
      expect([over(155, 70), over(-155, 70), over(0, 70)]).toEqual([NOTHING, NOTHING, NOTHING]);
      // Red goes from the upper left to the lower left. There, 20 degrees of latitude are 58 of longitude.
      const turned = await drawnOn(overlayOf(box(80, 60, 100, 80, 90)), [75, 72]);
      expect([turned(75, 72), turned(105, 72), turned(75, 68), turned(105, 68)]).toEqual([
        GREEN,
        WHITE,
        RED,
        BLUE,
      ]);
      const plain = `<GroundOverlay><color>ff0000ff</color>${box(80, 60, 100, 80)}</GroundOverlay>`;
      const colored = await drawnOn(plain, [90, 70]);
      expect([colored(82, 62), colored(98, 78), colored(75, 70)]).toEqual([RED, RED, NOTHING]);
    });

    it("is exact far zoomed in, and on a conic map", async () => {
      // The upper left corner of the image is in the middle, at 10 cm for each pixel.
      const [x, y] = projectionFrom(new Proj4Projection("EPSG:5041")).project(80, 80);
      const step = 2e-5;
      const close = await drawnOn(overlayOf(box(80, 60, 100, 80)), [80 + step, 80 - step], {
        bbox: [x - 10, y - 10, x + 10, y + 10],
      });
      expect(close(80 + step, 80 - step)).toEqual(RED);
      expect([close(80 - step, 80 - step), close(80 + step, 80 + step)]).toEqual([
        NOTHING,
        NOTHING,
      ]);
      // Two pixels on each side of the edge.
      expect([close(80 + step, 80 - 2e-6), close(80 + step, 80 + 2e-6)]).toEqual([RED, NOTHING]);

      const usa: BoundingBox = [-2.4e6, 2e5, 2.3e6, 3.2e6];
      const at = await drawnOn(overlayOf(box(-120, 30, -70, 48)), [-110, 45], {
        bbox: usa,
        crs: "EPSG:5070",
      });
      expect([at(-119, 47), at(-71, 47), at(-119, 31), at(-94, 47.5), at(-94, 30.5)]).toEqual([
        RED,
        GREEN,
        BLUE,
        GREEN,
        WHITE,
      ]);
      expect([at(-95, 48.8), at(-95, 29.2), at(-122, 40)]).toEqual([NOTHING, NOTHING, NOTHING]);
    });

    it("has an outline along the parallels when there is no image", async () => {
      const blocked = overlayOf(box(-60, 60, 60, 80), "", "http://127.0.0.1:9/a.png");
      const at = await drawnOn(blocked, [30, 60]);
      const edge = Array.from({ length: 41 }, (_, index) => at(-60 + 3 * index, 60)[3] ?? 0);
      expect(Math.min(...edge)).toBeGreaterThan(100);
      expect(at(0, 70)).toEqual(NOTHING);
    });
  });

  it("draws the outline and says why when there is no image, and tries again with a proxy", async () => {
    const { kml: plugin, nodes, load, picture } = await start();
    const events: string[] = [];
    plugin.on("message", ({ type, layer }) => events.push(`${type} ${layer}`));
    // Nothing listens there.
    const blocked = "http://127.0.0.1:9/a.png";
    await load(gxKml(overlayOf(box(-0.5, -0.5, 0.5, 0.5), "", blocked)));
    const view = () => picture(near, 40);
    await drawn(view, [10, 20]);
    expect((await view())(20, 20)).toEqual(NOTHING);
    const image = async () => (await nodes())[0]?.image;
    expect(await image()).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/A proxy can help/),
    });
    expect(events).toContain("images test");

    // This page is the proxy, and has nothing to give.
    const proxy = new URL("/not-there.png?import&url={url}", location.href).href;
    await plugin.request({ type: "proxy", proxy });
    await view();
    await vi.waitFor(async () =>
      expect(await image()).toMatchObject({ message: "The proxy answered with status 404" }),
    );
    await expect(plugin.request({ type: "proxy", proxy: "https://a.example/" })).rejects.toThrow(
      /needs \{url\}/,
    );
  });
});

const points = (style: string, more = ""): string =>
  `<Style id="i"><IconStyle>${style}</IconStyle></Style><Placemark><name>p</name>
  <styleUrl>#i</styleUrl><Point><coordinates>0,0</coordinates></Point></Placemark>${more}`;

/** An image of 100 pixels with the point in the middle, once the icon is there. */
async function drawnIcon(content: string, [x, y]: readonly [number, number]) {
  const server = await start();
  await server.load(await kmzOf(content));
  await vi.waitFor(
    async () => expect((await server.picture(near, 100))(x, y)).not.toEqual(NOTHING),
    { timeout: 10_000 },
  );
  return { ...server, at: await server.picture(near, 100) };
}

describe("icons", () => {
  const image = "<Icon><href>files/a.png</href></Icon>";

  it("draws an icon around its point, over the shapes, and finds it by a click", async () => {
    const { maps, layers, at } = await drawnIcon(points(image, square("under")), [40, 40]);
    expect([at(40, 40), at(60, 40), at(40, 60), at(60, 60)]).toEqual([RED, GREEN, BLUE, WHITE]);
    const hit = async (i: number, j: number) => {
      const { answers } = await maps.getFeatureInfo({
        layers: layers(),
        crs: "EPSG:3857",
        bbox: near,
        width: 100,
        height: 100,
        i,
        j,
        infoFormat: "application/geo+json",
      });
      const content = answers[0]?.content as
        | KmlContract["info"]["application/geo+json"]
        | undefined;
      return content?.features.map(({ properties }) => properties["name"]);
    };
    expect(await hit(38, 62)).toEqual(["p"]);
    expect(await hit(10, 10)).toEqual(["under"]);
  });

  it("follows the scale, the hot spot, the heading and the color", async () => {
    const spot = '<hotSpot x="0" y="0" xunits="fraction" yunits="fraction"/>';
    const corner = await drawnIcon(points(`<scale>0.5</scale>${image}${spot}`), [53, 38]);
    // It is 16 pixels large, and its lower left corner is at the point.
    expect([corner.at(53, 38), corner.at(62, 46)]).toEqual([RED, WHITE]);
    expect([corner.at(46, 46), corner.at(53, 54), corner.at(69, 46)]).toEqual([
      NOTHING,
      NOTHING,
      NOTHING,
    ]);
    // The heading is clockwise, so what was in the upper left is in the upper right.
    const turned = await drawnIcon(points(`<heading>90</heading>${image}`), [60, 40]);
    expect([turned.at(60, 40), turned.at(60, 60)]).toEqual([RED, GREEN]);
    const tinted = await drawnIcon(points(`<color>800000ff</color>${image}`), [60, 60]);
    const [r = 0, g, b, a = 0] = tinted.at(60, 60);
    expect([g, b]).toEqual([0, 0]);
    expect(r).toBeGreaterThan(250);
    expect(Math.abs(a - 128)).toBeLessThan(3);
  });

  it("turns an icon with a heading with north, and no other one", async () => {
    const projections = new URL("./plugins/projections.ts", here).href;
    // North is to the left there.
    const [x, y] = [5_405_881, 2_000_000];
    const bbox: BoundingBox = [x - 1e5, y - 1e5, x + 1e5, y + 1e5];
    const drawnWith = async (style: string) => {
      const { maps, layers, load, picture } = await start([], { projections });
      await load(await kmzOf(points(`${style}${image}`).replace("0,0", "90,60")));
      const colors = async () => {
        const at = await picture(bbox, 100, "EPSG:5041");
        return [at(40, 40), at(60, 40), at(40, 60), at(60, 60)];
      };
      await vi.waitFor(async () => expect(await colors()).not.toContainEqual(NOTHING), {
        timeout: 10_000,
      });
      const { answers } = await maps.getFeatureInfo({
        layers: layers(),
        crs: "EPSG:5041",
        bbox,
        width: 100,
        height: 100,
        i: 40,
        j: 40,
        infoFormat: "application/geo+json",
      });
      expect(answers).toHaveLength(1);
      return colors();
    };
    expect(await drawnWith("")).toEqual([RED, GREEN, BLUE, WHITE]);
    // To the east is up, so it is as it was made.
    expect(await drawnWith("<heading>90</heading>")).toEqual([RED, GREEN, BLUE, WHITE]);
    // To the south is to the right.
    expect(await drawnWith("<heading>180</heading>")).toEqual([BLUE, RED, WHITE, GREEN]);
  });

  it("draws a circle when the icon is blocked, and says so", async () => {
    const link = "<Icon><href>http://127.0.0.1:9/a.png</href></Icon>";
    const { nodes, at } = await drawnIcon(points(link), [50, 50]);
    expect(at(50, 50)).toEqual([0x33, 0x88, 0xff, 255]);
    expect(at(40, 40)).toEqual(NOTHING);
    expect((await nodes())[0]?.image?.type).toBe("failed");
  });
});
