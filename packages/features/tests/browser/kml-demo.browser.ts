import { type BoundingBox, MapWorker } from "@map-worker/core";
import { strToU8, zipSync } from "fflate";
import { wfs } from "@map-worker/wfs";
import { wms } from "@map-worker/wms";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { KmlContract } from "../../examples/kml/contract.js";

/** Not written in one go, because Vite would replace a URL that it recognizes. */
const here = import.meta.url;
const url = new URL("../../examples/kml/worker/plugin.ts", here).href;
const DEGREE = 20037508.342789244 / 180;

type Changed = Extract<KmlContract["events"], { readonly type: "kml:changed" }>;

async function start(options: KmlContract["options"] = undefined) {
  const worker = new MapWorker();
  onTestFinished(() => worker.close());
  const kml = await worker.addPlugin<KmlContract>({ url, options });
  const maps = await worker.addProtocol(wms());
  const features = await worker.addProtocol(wfs());
  await maps.addLayers(kml);
  await features.addLayers(kml);
  let layers: Changed["layers"] = [];
  kml.on("message", (event) => {
    if (event.type === "kml:changed") layers = event.layers;
  });
  const rows = (offset = 0, limit = 100) => kml.request({ type: "kml:rows", offset, limit });
  const load = async (content: BlobPart, name = "test.kml") => {
    await kml.request({ type: "kml:load", source: { name, from: new File([content], name) } });
    await vi.waitFor(async () => expect((await rows()).rows[0]?.status?.type).not.toBe("loading"), {
      timeout: 20_000,
    });
  };
  const picture = async (bbox: BoundingBox, size = 20, crs = "EPSG:3857") => {
    const { image } = await maps.getMap({ layers, crs, bbox, width: size, height: size });
    const context = new OffscreenCanvas(size, size).getContext("2d");
    context?.drawImage(image, 0, 0);
    return (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
  };
  const pixel = async () => (await picture([-DEGREE, -DEGREE, DEGREE, DEGREE]))(10, 10);
  return { kml, maps, features, rows, load, pixel, picture, layers: () => layers };
}

const square = (name: string): string =>
  `<Placemark><name>${name}</name><styleUrl>#red</styleUrl><Polygon><outerBoundaryIs><LinearRing>
  <coordinates>-1,-1 1,-1 1,1 -1,1 -1,-1</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const kmlOf = (content: string): string => `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Style id="red"><PolyStyle><color>ff0000ff</color></PolyStyle></Style>${content}</Document></kml>`;

describe("the demo with KML files", () => {
  it("draws a file, hides what is unchecked, and finds what is clicked", async () => {
    const { kml, maps, features, rows, load, pixel, layers } = await start();
    await load(kmlOf(square("one")));
    expect(await pixel()).toEqual([255, 0, 0, 255]);
    const { rows: found, total } = await rows();
    expect(total).toBe(2);
    const { file = 0, node = 0 } = found[1] ?? {};

    const [layer = ""] = layers();
    const page = await features.getFeature({ typeName: layer });
    expect(page.features[0]?.properties).toMatchObject({ name: "one", node });
    const click = {
      layers: layers(),
      crs: "EPSG:3857",
      bbox: [-DEGREE, -DEGREE, DEGREE, DEGREE],
      width: 20,
      height: 20,
      i: 10,
      j: 10,
      infoFormat: "application/geo+json",
    } as const;
    expect((await maps.getFeatureInfo(click)).answers[0]?.content).toMatchObject({
      features: [{ properties: { node } }],
    });

    await kml.request({ type: "kml:show", file, node, shown: false });
    expect(await pixel()).toEqual([0, 0, 0, 0]);
    expect((await maps.getFeatureInfo(click)).answers).toEqual([]);
    await kml.request({ type: "kml:show", file, node, shown: true });
    expect(await pixel()).toEqual([255, 0, 0, 255]);

    await kml.request({ type: "kml:remove", file });
    await vi.waitFor(() => expect(layers()).toEqual([]));
    expect(await rows()).toEqual({ total: 0, rows: [] });
  });

  it("gives the page no more than the rows that it asks for", async () => {
    const received: string[] = [];
    const { kml, rows, load } = await start();
    kml.on("message", (event) => received.push(JSON.stringify(event)));
    const many = Array.from({ length: 20_000 }, (_, index) => square(`p${index}`)).join("");
    await load(kmlOf(`<Folder><name>Many</name><open>1</open>${many}</Folder>`));
    const answer = await rows(10_000, 20);
    expect(answer.total).toBe(20_002);
    expect(answer.rows.map(({ name }) => name)).toEqual(
      Array.from({ length: 20 }, (_, index) => `p${9_998 + index}`),
    );
    // The events say that something has changed, but not what is in the file.
    expect(received.length).toBeGreaterThan(0);
    expect(Math.max(...received.map((text) => text.length))).toBeLessThan(300);
    expect(received.some((text) => text.includes("p1"))).toBe(false);
  });

  it("says why a download failed, and goes on", async () => {
    const { kml, rows, load, pixel } = await start();
    const from = new URL("/not-there.kml?import", location.href).href;
    await kml.request({ type: "kml:load", source: { name: "gone", from } });
    await vi.waitFor(async () =>
      expect((await rows()).rows[0]?.status).toMatchObject({ type: "failed" }),
    );
    await load(kmlOf(square("one")));
    expect(await pixel()).toEqual([255, 0, 0, 255]);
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

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const WHITE = [255, 255, 255, 255];
const NOTHING = [0, 0, 0, 0];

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

const mercator = (latitude: number): number =>
  6_378_137 * Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));

describe("ground overlays in the demo", () => {
  const near: BoundingBox = [-DEGREE, -DEGREE, DEGREE, DEGREE];
  type Pixels = Awaited<ReturnType<Awaited<ReturnType<typeof start>>["picture"]>>;
  /** The image is loaded when it is first drawn, and then drawn again. */
  const drawn = async (picture: () => Promise<Pixels>, [x, y]: readonly [number, number]) => {
    await vi.waitFor(async () => expect((await picture())(x, y)).not.toEqual(NOTHING), {
      timeout: 10_000,
    });
    return picture();
  };

  it("draws the image of a KMZ under the shapes, and hides it", async () => {
    const { kml, rows, load, picture } = await start();
    await load(
      await kmzOf(square("over it").replaceAll("1", "0.2") + overlayOf(box(-1, -1, 1, 1))),
    );
    const at = await drawn(() => picture(near, 40), [5, 5]);
    expect([at(5, 5), at(34, 5), at(5, 34), at(34, 34)]).toEqual([RED, GREEN, BLUE, WHITE]);
    const { file = 0, node = 0, kind } = (await rows()).rows[2] ?? {};
    expect(kind).toBe("overlay");
    await kml.request({ type: "kml:show", file, node, shown: false });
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
    const { kml, rows, load, picture } = await start();
    await load(await kmzOf(overlayOf(box(-1, -1, 1, 1, 90))));
    const turned = await drawn(() => picture(near, 40), [5, 5]);
    // Red goes from the upper left to the lower left.
    expect([turned(5, 5), turned(34, 5), turned(5, 34), turned(34, 34)]).toEqual([
      GREEN,
      WHITE,
      RED,
      BLUE,
    ]);
    await kml.request({ type: "kml:remove", file: (await rows()).rows[0]?.file ?? 0 });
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

  it("draws the outline and says why when there is no image, and tries again with a proxy", async () => {
    const { kml, rows, load, picture } = await start();
    // Nothing listens there.
    const blocked = "http://127.0.0.1:9/a.png";
    await load(gxKml(overlayOf(box(-0.5, -0.5, 0.5, 0.5), "", blocked)));
    const view = () => picture(near, 40);
    await drawn(view, [10, 20]);
    expect((await view())(20, 20)).toEqual(NOTHING);
    expect((await rows()).rows[1]?.image).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/A proxy can help/),
    });

    // This page is the proxy, and has nothing to give.
    const proxy = new URL("/not-there.png?import&url={url}", location.href).href;
    await kml.request({ type: "kml:proxy", proxy });
    await view();
    await vi.waitFor(async () =>
      expect((await rows()).rows[1]?.image).toMatchObject({
        message: "The proxy answered with status 404",
      }),
    );
    await expect(kml.request({ type: "kml:proxy", proxy: "https://a.example/" })).rejects.toThrow(
      /needs \{url\}/,
    );
  });

  it("gives a file back as it was", async () => {
    const { kml, rows, load } = await start();
    const content = kmlOf(square("one"));
    await load(content, "My file.kml");
    const { file: id = 0 } = (await rows()).rows[0] ?? {};
    const mine = await kml.request({ type: "kml:save", saving: "a", from: id });
    expect([mine.name, await mine.file.text()]).toEqual(["My file.kml", content]);
    const from = URL.createObjectURL(new Blob([content]));
    const source = { name: "From the Web", from };
    const web = await kml.request({ type: "kml:save", saving: "b", from: source });
    expect([web.name, await web.file.text()]).toEqual(["from-the-web.kml", content]);
    URL.revokeObjectURL(from);
  });
});

const points = (style: string, more = ""): string =>
  `<Style id="i"><IconStyle>${style}</IconStyle></Style><Placemark><name>p</name>
  <styleUrl>#i</styleUrl><Point><coordinates>0,0</coordinates></Point></Placemark>${more}`;

describe("icons in the demo", () => {
  const near: BoundingBox = [-DEGREE, -DEGREE, DEGREE, DEGREE];
  const image = "<Icon><href>files/a.png</href></Icon>";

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

  it("draws a circle when the icon is blocked, and says so", async () => {
    const link = "<Icon><href>http://127.0.0.1:9/a.png</href></Icon>";
    const { rows, at } = await drawnIcon(points(link), [50, 50]);
    expect(at(50, 50)).toEqual([0x33, 0x88, 0xff, 255]);
    expect(at(40, 40)).toEqual(NOTHING);
    expect((await rows()).rows[1]?.image?.type).toBe("failed");
  });
});
