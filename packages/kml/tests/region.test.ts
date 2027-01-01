import type { BoundingBox } from "@map-worker/core/plugin";
import { projectionFrom } from "@map-worker/toolkit/drawing";
import { Proj4Projection } from "@mapez/mapi-proj4";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LoadedFile } from "../src/internal/loaded-file.ts";
import { type View, viewOf } from "../src/internal/region.ts";
import {
  at,
  HIDDEN,
  kml,
  link,
  load,
  nodeOf,
  rows,
  serve,
  settled,
  show,
  signal,
  WORLD,
} from "./linked-files.ts";

const B = "https://a.example/b.kml";
const C = "https://a.example/c.kml";

/** A region from the equator up, 10 degrees wide and high unless `size` says something else. */
const region = (west: number, least = 128, most = -1, size = 10): string =>
  `<Region><LatLonAltBox><north>${size}</north><south>0</south><east>${west + size}</east><west>${west}</west></LatLonAltBox>
  <Lod><minLodPixels>${least}</minLodPixels><maxLodPixels>${most}</maxLodPixels></Lod></Region>`;

/** An image of 256 pixels that is as many degrees wide and high, so 10 of them are 2560 / `size` pixels. */
const view = (west: number, size = 10, south = 0): View =>
  viewOf({
    crs: "EPSG:4326",
    bbox: [west, south, west + size, south + size],
    width: 256,
    height: 256,
    pixelRatio: 1,
  });

/** Draws an image, and waits for what it loads. */
const look = async (file: LoadedFile, image: View): Promise<void> => {
  file.loadIn(image);
  await settled(file);
};
const drawn = async (file: LoadedFile, image: View): Promise<readonly unknown[]> => {
  const ids = (await file.shapes(WORLD, signal, image)).map(({ id }) => id);
  const { features } = await file.store.query({ layer: "file", ids, limit: 99 }, signal);
  return features.map(({ properties }) => properties["name"]).toSorted();
};

const loadedOf = (file: LoadedFile): readonly string[] =>
  file
    .nodes(0, 0, 9999)
    .nodes.filter(({ link: state }) => state?.type === "loaded")
    .map(({ name }) => name);
/** Rows of the links, from one up to another. */
const rowsOf = (first: number, last: number): View =>
  viewOf({
    crs: "EPSG:4326",
    bbox: [0, first - 0.5, 10, last - 0.5],
    width: 256,
    height: 256,
    pixelRatio: 1,
  });

describe("a link with a region", () => {
  it("is loaded once its area is on the map, and large enough there", async () => {
    const asked = serve({ [B]: kml(at("p", 5)) });
    const file = await load(kml(link("b", B, region(0))));
    expect(asked).toEqual([]);
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "waiting" }, shown: "all" });
    await look(file, view(20));
    // Here it has 64 pixels.
    await look(file, view(0, 40));
    expect(asked).toEqual([]);
    await look(file, view(5, 10));
    await look(file, view(5, 10));
    expect(asked).toEqual([B]);
    expect(rows(file)).toEqual(["0 b (loaded)", "1 p"]);
  });

  it("is not loaded while it is hidden, or when it is too large", async () => {
    const asked = serve({ [B]: kml(at("p", 5)), [C]: kml(at("q", 5)) });
    const file = await load(
      kml(link("b", B, HIDDEN + region(0)) + link("c", C, region(0, 0, 256))),
    );
    await look(file, view(0));
    expect(asked).toEqual([]);
    show(file, "b", true);
    await settled(file);
    expect(asked).toEqual([]);
    await look(file, view(0));
    expect(asked).toEqual([B]);
  });

  it("gives the file a box, so that a map can go there", async () => {
    serve({ [B]: kml(at("p", 5)) });
    const file = await load(kml(link("b", B, region(0)) + link("c", C, region(20))));
    expect(file.box).toEqual([0, 0, 30, 10]);
    await look(file, view(0));
    expect(file.box).toEqual([0, 0, 30, 10]);
  });

  it("says which area has something new, also when that is only more links", async () => {
    serve({ [B]: kml(link("c", C, region(5, 128, -1, 5))), [C]: kml(at("p", 7)) });
    const onLinks = vi.fn<(hasEnded: boolean, area?: unknown) => void>();
    const file = await load(kml(link("b", B, region(0))), { onLinks });
    await look(file, view(0));
    expect(onLinks).toHaveBeenLastCalledWith(true, [5, 0, 10, 5]);
    await look(file, view(5, 5));
    expect(onLinks).toHaveBeenLastCalledWith(true, [7, 0, 7, 0]);
    expect(rows(file)).toEqual(["0 b (loaded)", "1 c (loaded)", "2 p"]);
    // Showing one that waits makes its area outdated too, so that the map asks for it.
    expect(file.boxOf([file.node(nodeOf(file, "b").node)])).toBeUndefined();
  });

  it("has the region of the folder that it is in", async () => {
    const asked = serve({ [B]: kml(at("p", 5)) });
    const file = await load(kml(`<Folder>${region(0)}${link("b", B)}</Folder>`));
    expect(asked).toEqual([]);
    await look(file, view(0));
    expect(asked).toEqual([B]);
  });

  it("can go over the antimeridian", async () => {
    const asked = serve({ [B]: kml(at("p", 180)), [C]: kml(at("q", 180)) });
    const over = region(0).replace("<east>10<", "<east>-175<").replace("<west>0<", "<west>175<");
    const file = await load(kml(link("b", B, over) + link("c", C, over)));
    await look(file, view(0));
    expect(asked).toEqual([]);
    await look(file, view(-180));
    expect(asked).toEqual([B, C]);
    expect(file.box).toEqual([-180, 0, 180, 10]);
  });

  it("can be 5 levels deep and more", async () => {
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const number = Number(/(\d+)\.kml/.exec(`${url}`)?.[1]);
      const next = link(`to ${number + 1}`, `${number + 1}.kml`, region(0));
      return new Response(kml(number < 12 ? next : at("end", 5)));
    });
    const file = await load("https://a.example/0.kml");
    for (let level = 0; level < 12; level += 1) {
      await look(file, view(0));
    }
    expect(rows(file).at(-1)).toBe("12 end");
  });

  it("tries one that failed again when it is on the map", async () => {
    const files: Record<string, string> = {};
    const asked = serve(files);
    const file = await load(kml(link("b", B, region(0))));
    await look(file, view(0));
    await look(file, view(0));
    expect(asked).toHaveLength(1);
    files[B] = kml(at("p", 5));
    const onLook = vi.fn<(area: unknown) => void>();
    file.onLook = onLook;
    expect(file.retryLinks()).toBe(true);
    expect(onLook).toHaveBeenCalledWith([0, 0, 10, 10]);
    expect(asked).toHaveLength(1);
    await look(file, view(0));
    expect(rows(file)).toEqual(["0 b (loaded)", "1 p"]);
  });
});

/** Ten links beside each other, whose files are only answered when `answer` is called. */
const startTen = async () => {
  const asked: string[] = [];
  const answers: (() => void)[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(`${url}`.replace(/.*\/(\d+)\.kml/, "$1"));
    await new Promise<void>((resolve) => answers.push(resolve));
    return new Response(kml(at("p", 5)));
  });
  const links = Array.from({ length: 10 }, (_, index) =>
    link(`${index}`, `https://a.example/${index}.kml`, region(index * 10)),
  );
  const file = await load(kml(links.join("")));
  const answer = async (): Promise<void> => {
    for (const resolve of answers.splice(0)) resolve();
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
  };
  return { file, asked, answer };
};
/** Images are told apart by their time. */
const later = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
/** An image of the links from one up to another, where each has 128 pixels or more. */
const linksOf = (first: number, last: number): View =>
  viewOf({
    crs: "EPSG:4326",
    bbox: [first * 10 + 1, 1, last * 10 - 1, 9],
    width: (last - first) * 256,
    height: 256,
    pixelRatio: 1,
  });

describe("links in an image that is drawn ahead", () => {
  it("are loaded after those that somebody waits for", async () => {
    const { file, asked, answer } = await startTen();
    file.loadIn(linksOf(0, 6));
    await later();
    file.loadIn(linksOf(6, 10), true);
    await vi.waitFor(() => expect(asked).toEqual(["0", "1", "2", "3"]));
    await answer();
    await vi.waitFor(() => expect(asked.slice(4)).toEqual(["4", "5", "6", "7"]));
  });

  it("go first as soon as the map shows them", async () => {
    const { file, asked, answer } = await startTen();
    file.loadIn(linksOf(0, 8), true);
    await vi.waitFor(() => expect(asked).toHaveLength(4));
    file.loadIn(linksOf(6, 8));
    await later();
    // What is drawn ahead after that does not put them back.
    file.loadIn(linksOf(0, 10), true);
    await answer();
    await vi.waitFor(() => expect(asked).toHaveLength(8));
    expect(asked.slice(4, 6)).toEqual(["6", "7"]);
  });
});

describe("what has a region", () => {
  it("is drawn while that is large enough, wherever the image is", async () => {
    const own = at("own", 5).replace("<Point>", `${region(0, 256, 512)}<Point>`);
    const file = await load(
      kml(`${at("always", 1)}${own}<Folder><name>f</name>${region(0, 0, 256)}${at("far", 2)}
        ${at("other", 3).replace("<Point>", `${region(0, 0)}<Point>`)}</Folder>`),
    );
    expect(await drawn(file, view(0, 20))).toEqual(["always", "far", "other"]);
    expect(await drawn(file, view(0, 10))).toEqual(["always", "other", "own"]);
    // A shape can reach out of its region, and is not to be cut at the edge of an image.
    expect(await drawn(file, view(50, 10))).toEqual(["always", "other", "own"]);
    expect(await drawn(file, view(0, 5))).toEqual(["always", "other"]);
    // WFS has all that is loaded.
    expect(await file.store.count({ layer: "file" }, signal)).toBe(4);
  });

  it("is drawn by the region of its document, which is that of the file", async () => {
    const file = await load(kml(region(0, 256) + at("p", 5)));
    expect(await drawn(file, view(0, 20))).toEqual([]);
    expect(await drawn(file, view(0, 10))).toEqual(["p"]);
  });

  it("is drawn only while the link that it came from is active", async () => {
    const image = `<GroundOverlay><name>o</name><LatLonBox>
      <north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay>`;
    serve({
      [B]: kml(at("p", 5) + image + at("own", 6).replace("<Point>", `${region(0, 0)}<Point>`)),
    });
    const file = await load(kml(link("b", B, region(0))));
    await look(file, view(0));
    expect(await drawn(file, view(0))).toEqual(["own", "p"]);
    expect(file.overlays(WORLD, view(0))).toHaveLength(1);
    expect(await drawn(file, view(0, 40))).toEqual([]);
    expect(file.overlays(WORLD, view(0, 40))).toEqual([]);
  });
});

describe("many links with regions", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  /** 1100 links, each 0.1 degrees wide, in rows of 100. */
  const many = Array.from({ length: 1100 }, (_, index) => {
    const [west, south] = [(index % 100) / 10, Math.floor(index / 100)];
    return link(
      `l${index}`,
      `https://a.example/${index}.kml`,
      `<Region><LatLonAltBox><north>${south + 0.1}</north><south>${south}</south>
      <east>${west + 0.1}</east><west>${west}</west></LatLonAltBox></Region>`,
    );
  }).join("");
  const start = async (): Promise<LoadedFile> => {
    vi.stubGlobal("fetch", async () => new Response(kml(at("p", 5))));
    return load(kml(many));
  };
  it("keeps 1000 at most, and lets go of what was drawn longest ago", async () => {
    const file = await start();
    await look(file, rowsOf(0, 1));
    vi.setSystemTime(Date.now() + 20_000);
    await look(file, rowsOf(1, 10));
    expect(loadedOf(file)).toHaveLength(1000);
    await look(file, rowsOf(10, 11));
    await vi.waitFor(() => expect(loadedOf(file)).toHaveLength(1000));
    expect(loadedOf(file)).toContain("l1099");
    expect(loadedOf(file)).not.toContain("l0");
    expect(nodeOf(file, "l0")).toMatchObject({
      link: { type: "waiting" },
      children: 0,
      shapes: 0,
      shown: "all",
    });
    expect(file.nodes(0, 0, 0).parent.shapes).toBe(1000);
    expect(await file.store.count({ layer: "file" }, signal)).toBe(1000);
    // It comes back when it is needed.
    vi.setSystemTime(Date.now() + 20_000);
    await look(file, rowsOf(0, 1));
    await vi.waitFor(() => expect(nodeOf(file, "l0").link?.type).toBe("loaded"));
    file.stop();
  }, 20_000);

  it("lets go of a file with all that is in it", async () => {
    const inner = Array.from({ length: 5 }, (_, index) =>
      link(`in ${index}`, `https://a.example/in-${index}.kml`, region(40)),
    ).join("");
    vi.stubGlobal(
      "fetch",
      async (url: string | URL) =>
        new Response(kml(`${url}` === B ? inner + at("own", 45) : at("p", 45))),
    );
    const file = await load(kml(link("b", B, region(40)) + many));
    await look(file, view(40));
    await look(file, view(40));
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "loaded" }, children: 6, shapes: 6 });
    vi.setSystemTime(Date.now() + 20_000);
    await look(file, rowsOf(0, 10));
    await vi.waitFor(() =>
      expect(nodeOf(file, "b")).toMatchObject({ link: { type: "waiting" }, children: 0 }),
    );
    expect(file.nodes(0, 0, 0).parent).toMatchObject({ shapes: 1000, shown: "all" });
    expect(await file.store.count({ layer: "file" }, signal)).toBe(1000);
    expect(file.status).toMatchObject({ features: 1000 });
    // Hidden while it waits, it is not loaded, and shown again it is.
    show(file, "b", false);
    vi.setSystemTime(Date.now() + 20_000);
    await look(file, view(40));
    expect(nodeOf(file, "b").link?.type).toBe("waiting");
    show(file, "b", true);
    await look(file, view(40));
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "loaded" }, children: 6 });
    file.stop();
  }, 20_000);

  it("wait for a link without a region, which somebody has asked for", async () => {
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      asked.push(`${url}`);
      await new Promise<void>((resolve) => answers.push(resolve));
      return new Response(kml(at("p", 5)));
    });
    const file = await load(kml(many + link("b", B, HIDDEN)));
    file.loadIn(rowsOf(0, 1));
    show(file, "b", true);
    await vi.waitFor(() => expect(asked).toHaveLength(4));
    answers[0]?.();
    await vi.waitFor(() => expect(asked).toHaveLength(5));
    expect(asked[4]).toBe(B);
    file.stop();
  });

  it("waits when all of them are on the map, and then looks again", async () => {
    const file = await start();
    const onLook = vi.fn<(area: unknown) => void>();
    file.onLook = onLook;
    await look(file, rowsOf(0, 11));
    expect(loadedOf(file)).toHaveLength(1000);
    expect(nodeOf(file, "l1099").link?.type).toBe("waiting");
    expect(onLook).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(onLook).toHaveBeenCalled();
    file.stop();
  }, 20_000);

  it("refreshes one only when an image needs it", async () => {
    const asked = serve({ [B]: kml(at("p", 5)) });
    const refresh = "<refreshMode>onInterval</refreshMode><refreshInterval>60</refreshInterval>";
    const file = await load(kml(link("b", B, region(0)).replace("</href>", `</href>${refresh}`)));
    const onLook = vi.fn<(area: unknown) => void>();
    file.onLook = onLook;
    await look(file, view(0));
    await vi.advanceTimersByTimeAsync(61_000);
    expect(asked).toHaveLength(1);
    expect(onLook).toHaveBeenCalledWith([0, 0, 10, 10]);
    await look(file, view(50));
    expect(asked).toHaveLength(1);
    file.loadIn(view(0));
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    file.stop();
  });
});

describe("the size of a region on a map that ends", () => {
  const METERS = 6_500_000;
  /** The earth from space, in 256 pixels, and 13,000 kilometers around the middle of a UTM zone. */
  const maps = {
    globe: ["+proj=ortho +lat_0=0 +lon_0=0 +datum=WGS84", 0],
    zone: ["EPSG:32633", 500_000],
  } as const;
  const sizeOn = (map: keyof typeof maps, area: BoundingBox): number => {
    const [definition, x] = maps[map];
    const { fits } = viewOf({
      crs: "",
      projection: projectionFrom(new Proj4Projection(definition)),
      bbox: [x - METERS, -METERS, x + METERS, METERS],
      width: 256,
      height: 256,
      pixelRatio: 1,
    });
    // The largest size from which it is active.
    return Array.from({ length: 1000 }, (_, least) => least).findLast((least) =>
      fits({ area, least, most: Infinity }),
    )!;
  };

  it("is nothing beyond the edge, so that no link there is loaded", () => {
    for (const map of ["globe", "zone"] as const) {
      for (const size of [1, 10]) {
        expect(sizeOn(map, [170, 10, 170 + size, 10 + size])).toBe(0);
      }
    }
  });

  it("is that of what can be seen at the edge", () => {
    // From 80 to 90 degrees, a globe has only 2 of its 256 pixels.
    expect(sizeOn("globe", [80, 0, 100, 10])).toBeGreaterThan(4);
    expect(sizeOn("globe", [80, 0, 100, 10])).toBeLessThan(10);
  });

  it("is that of the map for all of the earth, and as before away from the edge", () => {
    expect(sizeOn("globe", [-180, -90, 180, 90])).toBeGreaterThan(245);
    expect(sizeOn("globe", [-180, -90, 180, 90])).toBeLessThan(256);
    // 10 degrees are 1,100 kilometers, or 22 pixels.
    expect(sizeOn("globe", [0, 0, 10, 10])).toBeGreaterThan(20);
    expect(sizeOn("globe", [0, 0, 10, 10])).toBeLessThan(24);
  });
});
