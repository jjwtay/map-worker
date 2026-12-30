import { describe, expect, it } from "vitest";
import { gzipSync, strToU8, zipSync } from "fflate";

import { LoadedFile } from "../src/internal/loaded-file.ts";
import type { KmlNode } from "@map-worker/kml";

const kml = (content: string): string =>
  `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${content}</Document></kml>`;
const point = (name: string, more = ""): string =>
  `<Placemark><name>${name}</name>${more}<Point><coordinates>1,2</coordinates></Point></Placemark>`;
const line = (more: string): string =>
  `<Placemark>${more}<LineString><coordinates>0,0 1,1</coordinates></LineString></Placemark>`;
const lineStyle = (id: string, color: string): string =>
  `<Style id="${id}"><LineStyle><color>${color}</color><width>3</width></LineStyle></Style>`;

async function load(content: string | Uint8Array<ArrayBuffer>): Promise<LoadedFile> {
  const file = new LoadedFile({ name: "file", data: new Blob([content]) });
  await file.load(() => {});
  return file;
}

const WHITE = "rgb(255 255 255 / 1)";
const WORLD = [-180, -90, 180, 90] as const;
/** All that is in a file, with its depth. */
const rows = (file: LoadedFile): readonly string[] => {
  const visit = ({ node, name, kind }: KmlNode, depth: number): readonly string[] => [
    `${depth} ${kind} ${name}`,
    ...file.nodes(node, 0, 9999).nodes.flatMap((child) => visit(child, depth + 1)),
  ];
  return visit(file.nodes(0, 0, 0).parent, 0);
};
const { signal } = new AbortController();
const strokes = async (file: LoadedFile) =>
  (await file.shapes(WORLD, signal)).map(({ rule = -1 }) => file.looks[rule]?.stroke);

const overlay = (name: string, more: string, west = 10): string =>
  `<GroundOverlay><name>${name}</name>${more}<LatLonBox><north>1</north><south>0</south>
      <east>${west + 1}</east><west>${west}</west></LatLonBox></GroundOverlay>`;
const ring = (at: number): string =>
  `<LinearRing><coordinates>${at},${at} ${at + 1},${at} ${at + 1},${at + 1} ${at},${at}</coordinates></LinearRing>`;
/** Why the image `a.png` of the first overlay of a file is not there. */
const reasonIn = async (content: string | Uint8Array<ArrayBuffer>) => {
  const file = await load(content);
  await new Promise<void>((resolve) => file.images.get("a.png", resolve));
  const image = file.missingImageOf(1);
  return image?.type === "failed" ? image.message : image;
};

describe("LoadedFile", () => {
  it("has the tree of the file, and shows what is visible", async () => {
    const file = await load(
      kml(`<Folder><name>A</name><open>1</open>${point("one")}${point("two", "<visibility>0</visibility>")}</Folder>
        <Folder><name>B</name><visibility>0</visibility>${point("three")}</Folder>
        <GroundOverlay><name>Nowhere</name></GroundOverlay><ScreenOverlay><name>Map</name></ScreenOverlay>`),
    );
    expect(file.status).toMatchObject({ type: "loaded", problems: 0, missingStyles: 0 });
    expect(rows(file)).toEqual([
      "0 file file",
      "1 folder A",
      "2 point one",
      "2 point two",
      "1 folder B",
      "2 point three",
      "1 other Nowhere",
      "1 other Map",
    ]);
    expect(await file.shapes(WORLD, signal)).toHaveLength(1);
    expect(file.box).toEqual([1, 2, 1, 2]);
  });

  it("reads a file in a namespace that is almost right", async () => {
    const file = await load(
      `<kml xmlns="http://opengis.net/kml/2.2"><Document>${point("one")}</Document></kml>`,
    );
    expect(rows(file)).toEqual(["0 file file", "1 point one"]);
  });

  it("has the styles of another file in the archive with a bad value, which is a problem", async () => {
    const styles = kml(
      `<open>maybe</open><unheard/>${lineStyle("red", "ff0000ff")}${lineStyle("other", "ff000000")}`,
    );
    const lines = line("<styleUrl>styles.kml#red</styleUrl>").repeat(2);
    const file = await load(
      new Uint8Array(zipSync({ "doc.kml": strToU8(kml(lines)), "styles.kml": strToU8(styles) })),
    );
    expect(await strokes(file)).toEqual(["rgb(255 0 0 / 1)", "rgb(255 0 0 / 1)"]);
    expect(file.status).toMatchObject({ type: "loaded", problems: 1, missingStyles: 0 });
  });

  it("keeps a folder together that is in many pieces of the file", async () => {
    // A piece has about 65,000 characters.
    const many = Array.from({ length: 3000 }, (_, index) => point(`p${index}`)).join("");
    const file = await load(
      kml(`<Folder><name>A</name><Folder><name>B</name>${many}</Folder></Folder>
        <Folder><name>A</name>${point("last")}</Folder>`),
    );
    expect(rows(file).filter((row) => row.includes("folder"))).toEqual([
      "1 folder A",
      "2 folder B",
      "1 folder A",
    ]);
    expect(file.tree.root.children?.map(({ shapes }) => shapes)).toEqual([3000, 1]);
  });

  it("draws with shared styles, style maps and local ones, also when they come last", async () => {
    const map = `<StyleMap id="m"><Pair><key>normal</key><styleUrl>#red</styleUrl></Pair>
      <Pair><key>highlight</key><styleUrl>#green</styleUrl></Pair></StyleMap>`;
    const own = "<Style><LineStyle><color>ffff0000</color></LineStyle></Style>";
    const file = await load(
      kml(
        line("<styleUrl>#m</styleUrl>") +
          line(`<styleUrl>#red</styleUrl>${own}`) +
          line("") +
          lineStyle("red", "ff0000ff") +
          lineStyle("green", "ff00ff00") +
          map,
      ),
    );
    expect(await strokes(file)).toEqual(["rgb(255 0 0 / 1)", "rgb(0 0 255 / 1)", WHITE]);
    const [first, second] = file.tree.root.children ?? [];
    expect(first && file.place(first)).toMatchObject({
      ids: ["0"],
      bbox: [0, 0, 1, 1],
      highlight: { stroke: "rgb(0 255 0 / 1)", strokeWidth: 3 },
    });
    expect(second && file.place(second)).not.toHaveProperty("highlight");
  });

  it("is white where the style has no color, as KML says", async () => {
    const area = `<Placemark><styleUrl>#s</styleUrl><Polygon><outerBoundaryIs><LinearRing>
      <coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
    const file = await load(
      kml(`<Style id="s"><LineStyle><width>1.5</width></LineStyle>
        <PolyStyle><color>800000ff</color></PolyStyle></Style>
        ${area}${line("<styleUrl>#s</styleUrl>")}`),
    );
    expect(await strokes(file)).toEqual([WHITE, WHITE]);
    expect(file.looks[0]?.fill).toMatch(/^rgb\(255 0 0 /);
    const [plain] = (await load(kml(area.replace("#s", "#none")))).looks;
    expect(plain).toMatchObject({ fill: WHITE, stroke: WHITE, strokeWidth: 1 });
    expect(file.looks[0]?.strokeWidth).toBe(1.5);
  });

  it("takes styles from another file of a KMZ, whatever its name is", async () => {
    const archive = zipSync({
      "doc.kml": strToU8(
        kml(line("<styleUrl>styles/s.kml#red</styleUrl>") + line("<styleUrl>no.kml#a</styleUrl>")),
      ),
      "styles/s.kml": strToU8(kml(lineStyle("red", "ff0000ff"))),
    });
    const file = await load(new Uint8Array(archive));
    expect(await strokes(file)).toEqual(["rgb(255 0 0 / 1)", WHITE]);
    expect(file.status).toMatchObject({ type: "loaded", missingStyles: 1 });
  });

  it("unpacks a file that is compressed with gzip", async () => {
    const file = await load(new Uint8Array(gzipSync(strToU8(kml(point("A") + point("B"))))));
    expect(file.status).toMatchObject({ type: "loaded" });
    expect(file.nodes(0, 0, 10).nodes.map(({ name }) => name)).toEqual(["A", "B"]);
  });

  it("splits a placemark with several kinds of geometry", async () => {
    const file = await load(
      kml(`<Placemark><name>both</name><MultiGeometry>
        <Point><coordinates>5,5</coordinates></Point>
        <Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon>
        </MultiGeometry></Placemark>`),
    );
    const [both] = file.tree.root.children ?? [];
    expect(both && file.place(both)).toMatchObject({ ids: ["0", "1"], bbox: [0, 0, 5, 5] });
    expect(file.tree.root.shapes).toBe(1);
    expect(await file.shapes(WORLD, signal)).toHaveLength(2);
  });

  it("keeps the boxes of others apart from a placemark without positions", async () => {
    const file = await load(
      kml(`<Placemark><name>empty</name><MultiGeometry/></Placemark>${point("p")}`),
    );
    const [empty, second] = file.tree.root.children ?? [];
    expect(empty && file.place(empty)).toEqual({ ids: [] });
    expect(second && file.place(second)).toMatchObject({ ids: ["0"], bbox: [1, 2, 1, 2] });
  });

  it("names a placemark after its data when it has no name", async () => {
    const data = `<ExtendedData><Data name="id"><value>7</value></Data>
      <Data name="ntaname"><value>Greenpoint</value></Data></ExtendedData>`;
    expect(rows(await load(kml(line(data))))[1]).toBe("1 line Greenpoint · 1");
  });

  it("says why a file cannot be read", async () => {
    expect((await load("hello")).status).toMatchObject({ type: "failed" });
    expect((await load("")).status).toEqual({
      type: "failed",
      message: "The file is empty",
      features: 0,
    });
  });

  it("says how many features it has, also when only the start could be read", async () => {
    const both = `<Placemark><MultiGeometry><Point><coordinates>1,2</coordinates></Point>
      <LineString><coordinates>0,0 1,1</coordinates></LineString></MultiGeometry></Placemark>`;
    const file = await load(
      kml(`${both}${point("one")}<Placemark><name>nowhere</name></Placemark>`),
    );
    // Those that WFS has.
    expect(file.status).toMatchObject({ type: "loaded", features: 3 });
    expect(await file.store.count({ layer: "file" }, signal)).toBe(3);
    const many = Array.from({ length: 20_000 }, (_, i) => point(`${i}`)).join("");
    const broken = await load(kml(`${many}</Folder>`));
    const count = await broken.store.count({ layer: "file" }, signal);
    expect(count).toBeGreaterThan(0);
    expect(broken.status).toMatchObject({ type: "failed", features: count });
  });

  it("has a limit for the size of the file, and of the one in an archive", async () => {
    const long = kml(point("one", `<description>${"a".repeat(5000)}</description>`));
    const zipped = new Uint8Array(zipSync({ "doc.kml": strToU8(long) }));
    expect(zipped.length).toBeLessThan(1000);
    for (const content of [long, new Uint8Array(gzipSync(strToU8(long))), zipped]) {
      const file = new LoadedFile({ name: "file", data: new Blob([content]) }, { maxBytes: 1000 });
      await file.load(() => {});
      expect(file.status).toEqual({
        type: "failed",
        message: 'There are more than 1,000 bytes, which is the "maxBytes" of the plugin',
        features: 0,
      });
    }
  });

  it("has the same limit for the files of an archive with its styles", async () => {
    const styles = kml(
      `${lineStyle("s", "ff0000ff")}<description>${"a".repeat(5000)}</description>`,
    );
    const files = {
      "doc.kml": kml(line("<styleUrl>styles.kml#s</styleUrl>")),
      "styles.kml": styles,
    };
    const entries = Object.entries(files).map(([path, text]) => [path, strToU8(text)] as const);
    const data = new Blob([new Uint8Array(zipSync(Object.fromEntries(entries)))]);
    const statusWith = async (maxBytes: number) => {
      const file = new LoadedFile({ name: "file", data }, { maxBytes });
      await file.load(() => {});
      return file.status;
    };
    expect(await statusWith(10_000)).toMatchObject({ type: "loaded", missingStyles: 0 });
    expect(await statusWith(1000)).toMatchObject({
      type: "failed",
      message: expect.stringMatching(/more than 1,000 bytes.*maxBytes/),
    });
  });

  it("has the overlays that are shown, those with a higher order on top", async () => {
    const file = await load(
      kml(
        overlay("top", "<drawOrder>5</drawOrder>") +
          overlay("low", "<color>80ffffff</color>") +
          overlay("hidden", "<visibility>0</visibility>", 50) +
          point("p"),
      ),
    );
    const orders = () => file.overlays(WORLD).map(({ order, opacity }) => [order, opacity]);
    expect(rows(file).slice(1, 4)).toEqual(["1 overlay top", "1 overlay low", "1 overlay hidden"]);
    expect(orders()).toEqual([
      [0, 128 / 255],
      [5, 1],
    ]);
    // What is hidden at first does not count for what the map shows.
    expect(file.box).toEqual([1, 0, 11, 2]);
    expect(file.overlays([20, 0, 30, 1])).toEqual([]);
    const hidden = file.tree.root.children?.[2];
    expect(hidden && file.place(hidden)).toMatchObject({ ids: [], bbox: [50, 0, 51, 1] });
    expect(hidden && file.boxOf(file.tree.setShown(hidden, true))).toEqual([50, 0, 51, 1]);
    expect(orders()).toHaveLength(3);
  });

  it("has a box when all that it has is hidden", async () => {
    const file = await load(kml(overlay("hidden", "<visibility>0</visibility>")));
    expect(file.box).toEqual([10, 0, 11, 1]);
  });

  it("gets images from the folder of the KML in an archive, whatever their case", async () => {
    const archive = zipSync({
      "maps/doc.kml": strToU8(kml(overlay("a", "<Icon><href>../Img/a%20b.PNG</href></Icon>"))),
      "img/A b.png": strToU8("image"),
    });
    const file = await load(new Uint8Array(archive));
    const [{ href = "" } = {}] = file.overlays(WORLD);
    await new Promise<void>((resolve) => file.images.get(href, resolve));
    const found = file.images.get(href, () => {});
    expect(found.type === "ready" && (await found.blob.text())).toBe("image");
  });

  it("says why there is no image", async () => {
    const image = overlay("a", "<Icon><href>a.png</href></Icon>");
    expect(await reasonIn(kml(image))).toMatch(/A KMZ can have both/);
    const archive = new Uint8Array(zipSync({ "doc.kml": strToU8(kml(image)) }));
    expect(await reasonIn(archive)).toBe('The archive has no file "a.png"');
  });

  it("reads all holes of a polygon that city portals write", async () => {
    const file = await load(
      kml(`<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 9,0 9,9 0,0</coordinates></LinearRing></outerBoundaryIs>
        <innerBoundaryIs>${ring(1)}${ring(3)}</innerBoundaryIs></Polygon></Placemark>`),
    );
    expect(file.status).toMatchObject({ type: "loaded", problems: 0 });
    const { features } = await file.store.query({ layer: "file", limit: 1 }, signal);
    expect(features[0]?.geometry).toMatchObject({ coordinates: { length: 3 } });
  });

  it("has the icon of each point, and the pushpin where there is none", async () => {
    const icon = (content: string) =>
      point("p", `<Style><IconStyle>${content}</IconStyle></Style>`);
    const file = await load(
      kml(
        point("plain") +
          icon(`<color>80ff0000</color><scale>2</scale><heading>90</heading>
            <Icon><href> a.png </href></Icon><hotSpot x="0" y="1" xunits="pixels" yunits="fraction"/>`) +
          icon("<Icon/>") +
          icon("<scale>0</scale>"),
      ),
    );
    const icons = (await file.shapes(WORLD, signal)).map(({ rule = -1 }) => file.icons.get(rule));
    expect(icons[0]).toMatchObject({
      href: expect.stringMatching(/ylw-pushpin\.png$/),
      size: 32,
      opacity: 1,
    });
    expect(icons[1]).toEqual({
      href: "a.png",
      size: 64,
      heading: 90,
      color: "rgb(0 0 255)",
      opacity: 128 / 255,
      hotSpot: { x: 0, y: 1, xunits: "pixels", yunits: "fraction" },
    });
    // An empty icon and a scale of 0 both say that nothing is to be drawn.
    expect(icons.slice(2)).toEqual([undefined, undefined]);
  });

  it("cuts an icon out of an image with many", async () => {
    const style = `<Style><IconStyle><Icon><href>p.png</href><gx:x>32</gx:x><gx:y>64</gx:y>
      <gx:w>16</gx:w><gx:h>16</gx:h></Icon></IconStyle></Style>`;
    const file = await load(
      kml(point("p", style)).replace("<kml ", '<kml xmlns:gx="http://www.google.com/kml/ext/2.2" '),
    );
    expect([...file.icons.values()][0]?.part).toEqual({ x: 32, y: 64, w: 16, h: 16 });
  });

  it("finds an icon next to the KML file in the archive that has its style", async () => {
    const styles = `<Style id="i"><IconStyle><Icon><href>i.png</href></Icon></IconStyle></Style>`;
    const archive = zipSync({
      "doc.kml": strToU8(kml(point("p", "<styleUrl>styles/s.kml#i</styleUrl>"))),
      "styles/s.kml": strToU8(kml(styles)),
      "styles/i.png": strToU8("icon"),
      "i.png": strToU8("another icon"),
    });
    const file = await load(new Uint8Array(archive));
    const [{ rule = -1 } = {}] = await file.shapes(WORLD, signal);
    const { href = "" } = file.icons.get(rule) ?? {};
    await new Promise<void>((resolve) => file.images.get(href, resolve));
    const found = file.images.get(href, () => {});
    expect(found.type === "ready" && (await found.blob.text())).toBe("icon");
  });
});
