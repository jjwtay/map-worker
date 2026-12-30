import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LoadedFile } from "../src/internal/loaded-file.ts";
import {
  all,
  at,
  HIDDEN,
  kml,
  link,
  load,
  nodeOf,
  point,
  rows,
  serve,
  settled,
  show,
  signal,
  WORLD,
} from "./linked-files.ts";

const B = "https://a.example/b.kml";
const C = "https://a.example/c.kml";
const EACH_MINUTE = "<refreshMode>onInterval</refreshMode><refreshInterval>60</refreshInterval>";
const fresh = (name: string, href: string, more = "", refresh = EACH_MINUTE): string =>
  link(name, href, more).replace("</href>", `</href>${refresh}`);
const folder = (name: string, content: string): string =>
  `<Folder><name>${name}</name>${content}</Folder>`;

const opened: LoadedFile[] = [];
const open = async (...args: Parameters<typeof load>): Promise<LoadedFile> => {
  const file = await load(...args);
  opened.push(file);
  return file;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
});
afterEach(() => {
  opened.splice(0).forEach((file) => file.stop());
  vi.useRealTimers();
});

const wait = async (seconds: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
};
const names = async (file: LoadedFile): Promise<readonly unknown[]> => {
  const { features } = await file.store.query({ layer: "file", limit: 999 }, signal);
  return features.map(({ properties }) => properties["name"]).toSorted();
};
const becomes = async (file: LoadedFile, expected: readonly string[]): Promise<void> =>
  vi.waitFor(() => expect(rows(file)).toEqual(expected));

describe("a link that refreshes", () => {
  it("replaces what it had, also for WFS and in the box", async () => {
    const files = { [B]: kml(at("x", 10) + at("y", 50)) };
    const asked = serve(files);
    const file = await open(kml(fresh("b", B)));
    expect(file.box).toEqual([10, 0, 50, 0]);
    files[B] = kml(at("y", 20) + at("z", 30));
    await wait(50);
    expect(asked).toHaveLength(1);
    await wait(11);
    await becomes(file, ["0 b (loaded)", "1 y", "1 z"]);
    expect(await names(file)).toEqual(["y", "z"]);
    expect(await file.shapes(WORLD, signal)).toHaveLength(2);
    expect(file.box).toEqual([20, 0, 30, 0]);
    expect(file.nodes(0, 0, 0).parent).toMatchObject({ shapes: 2, shown: "all" });
    await wait(61);
    await vi.waitFor(() => expect(asked).toHaveLength(3));
  });

  it("keeps the numbers of nodes that are there again, and says them in the features", async () => {
    const files = {
      [B]: kml(folder("f", at("x", 1) + at("same", 2) + at("same", 3)) + at("y", 4)),
    };
    serve(files);
    const file = await open(kml(fresh("b", B)));
    const before = Object.fromEntries(all(file).map(({ name, node }) => [name, node]));
    files[B] = kml(at("new", 9) + folder("f", at("same", 5) + at("same", 6) + at("x", 7)));
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 new", "1 f", "2 same", "2 same", "2 x"]);
    expect(nodeOf(file, "f").node).toBe(before["f"]);
    expect(nodeOf(file, "x").node).toBe(before["x"]);
    expect(new Set(all(file).map(({ node }) => node)).size).toBe(6);
    expect(() => file.node(before["y"] ?? -1)).toThrow(/no node/);
    const { ids, bbox } = file.place(file.node(before["x"] ?? -1));
    expect(bbox).toEqual([7, 0, 7, 0]);
    const { features } = await file.store.query({ layer: "file", ids, limit: 9 }, signal);
    expect(features.map(({ properties }) => properties)).toMatchObject([
      { name: "x", node: before["x"] },
    ]);
  });

  it("keeps the numbers of placemarks without names", async () => {
    const nameless = "<Placemark><Point><coordinates>1,2</coordinates></Point></Placemark>";
    const asked = serve({ [B]: kml(nameless + nameless) });
    const file = await open(kml(point("p") + fresh("b", B)));
    const before = all(file);
    const [{ ids: [old] = [] } = {}] = before
      .slice(-1)
      .map(({ node }) => file.place(file.node(node)));
    await wait(61);
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await vi.waitFor(() =>
      expect(file.place(file.node(before.at(-1)?.node ?? -1)).ids).not.toEqual([old]),
    );
    expect(all(file)).toEqual(before);
  });

  it("keeps what was hidden or shown", async () => {
    const files = {
      [B]: kml(folder("off", at("x", 1)) + at("hidden", 2) + at("shown", 3) + point("h", HIDDEN)),
    };
    serve(files);
    const file = await open(kml(fresh("b", B)));
    show(file, "off", false);
    show(file, "hidden", false);
    show(file, "h", true);
    files[B] = files[B].replace("</Folder>", `${at("more", 4)}</Folder>`);
    await wait(61);
    await vi.waitFor(() => expect(nodeOf(file, "more").shown).toBe("off"));
    const shown = Object.fromEntries(all(file).map((node) => [node.name, node.shown]));
    expect(shown).toMatchObject({ off: "off", x: "off", hidden: "off", shown: "all", h: "all" });
    expect(await file.shapes(WORLD, signal)).toHaveLength(2);
    expect(nodeOf(file, "b")).toMatchObject({ shapes: 5, shown: "some" });
  });

  it("keeps what it had when the download fails, and says so", async () => {
    const files: Record<string, string> = { [B]: kml(point("p")) };
    serve(files);
    const file = await open(kml(fresh("b", B)));
    const before = nodeOf(file, "p");
    delete files[B];
    await wait(61);
    await vi.waitFor(() =>
      expect(nodeOf(file, "b").link).toEqual({
        type: "loaded",
        outdated: expect.stringMatching(/404/),
      }),
    );
    expect(nodeOf(file, "p")).toEqual(before);
    files[B] = "<kml><Document><Placemark><name>half</name></Placemark>";
    await wait(61);
    await wait(1);
    expect(nodeOf(file, "b").link).toMatchObject({ outdated: expect.not.stringMatching(/404/) });
    expect(await names(file)).toEqual(["p"]);
    files[B] = kml(point("q"));
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 q"]);
    expect(nodeOf(file, "b").link).toEqual({ type: "loaded" });
  });

  it("tries again by itself when it failed at first", async () => {
    const files: Record<string, string> = {};
    serve(files);
    const file = await open(kml(fresh("b", B)));
    expect(nodeOf(file, "b").link?.type).toBe("failed");
    files[B] = kml(point("p"));
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 p"]);
  });

  it("waits while it is hidden, and refreshes at once when it is shown again", async () => {
    const asked = serve({ [B]: kml(point("p")) });
    const file = await open(kml(fresh("b", B)));
    show(file, "b", false);
    await wait(200);
    expect(asked).toHaveLength(1);
    show(file, "b", true);
    await vi.waitFor(() => expect(asked).toHaveLength(2));
  });

  it("goes on when there is nothing in it", async () => {
    const files = { [B]: kml("") };
    serve(files);
    const file = await open(kml(fresh("b", B) + point("p")));
    files[B] = kml(point("q"));
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 q", "0 p"]);
    expect(nodeOf(file, "q").shown).toBe("all");
  });

  it("follows the time that the file expires", async () => {
    const control =
      "<NetworkLinkControl><minRefreshPeriod>300</minRefreshPeriod></NetworkLinkControl>";
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      asked.push(url.href);
      const content = kml(point("p"));
      return new Response(
        url.href === C ? content.replace("<Document>", `${control}<Document>`) : content,
        { headers: { "Cache-Control": "max-age=120" } },
      );
    });
    const mode = "<refreshMode>onExpire</refreshMode>";
    await open(kml(fresh("b", B, "", mode) + fresh("c", C, "", mode)));
    await wait(119);
    expect(asked).toHaveLength(2);
    await wait(2);
    await vi.waitFor(() => expect(asked).toEqual([B, C, B]));
    await wait(180);
    await vi.waitFor(() => expect(asked.filter((url) => url === C)).toHaveLength(2));
  });

  it("asks the server, and not only the cache of the browser", async () => {
    const caches: (string | undefined)[] = [];
    vi.stubGlobal("fetch", async (_url: URL, { cache }: RequestInit) => {
      caches.push(cache);
      return new Response(kml(point("p")));
    });
    await open(kml(fresh("b", B)));
    await wait(61);
    await vi.waitFor(() => expect(caches).toEqual(["default", "no-cache"]));
  });

  it("keeps the files that links in it have loaded", async () => {
    const files = { [B]: kml(link("c", C) + link("gone", C)), [C]: kml(point("in c")) };
    const asked = serve(files);
    const file = await open(kml(fresh("b", B)));
    show(file, "c", false);
    const before = nodeOf(file, "c");
    files[B] = kml(point("p") + link("c", C));
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 p", "1 c (loaded)", "2 in c"]);
    expect(nodeOf(file, "c")).toEqual(before);
    expect(asked).toHaveLength(4);
    expect(await names(file)).toEqual(["in c", "p"]);
    expect(nodeOf(file, "b")).toMatchObject({ shapes: 2, shown: "some" });
  });

  it("does not count what is gone", async () => {
    const files = {
      [B]: kml(link("c0", C)),
      [C]: kml(point("in c")),
    };
    vi.stubGlobal("fetch", async (url: URL) => new Response(url.href === B ? files[B] : files[C]));
    const file = await open(kml(fresh("b", B)));
    // 160 in all, of which there are never more than 41 at once.
    for (let turn = 1; turn <= 4; turn += 1) {
      const some = Array.from({ length: 40 }, (_, index) => `c${turn}-${index}`);
      files[B] = kml(some.map((name) => link(name, `${C}?${name}`)).join(""));
      await wait(61);
      await becomes(file, [
        "0 b (loaded)",
        ...some.flatMap((name) => [`1 ${name} (loaded)`, "2 in c"]),
      ]);
    }
    expect(await names(file)).toEqual(Array.from({ length: 40 }, () => "in c"));
    expect(file.status).toMatchObject({ features: 40 });
  });

  it("replaces an archive with all that is in it", async () => {
    const Z = "https://a.example/z.kmz";
    const overlay = `<GroundOverlay><name>o</name><Icon><href>o.png</href></Icon><LatLonBox>
      <north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay>`;
    const archive = (text: string) =>
      new Uint8Array(
        zipSync({
          "doc.kml": strToU8(kml(link("in", "in.kml") + overlay)),
          "in.kml": strToU8(kml(point(text))),
          "o.png": strToU8(text),
        }),
      );
    const files = { [Z]: archive("old") };
    serve(files);
    const file = await open(kml(fresh("z", Z)));
    const image = async (): Promise<string> => {
      const found = file.images.get(file.overlays(WORLD)[0]?.href ?? "", () => {});
      return found.type === "ready" ? found.blob.text() : found.type;
    };
    await vi.waitFor(async () => expect(await image()).toBe("old"));
    files[Z] = archive("new");
    await wait(61);
    await becomes(file, ["0 z (loaded)", "1 in (loaded)", "2 new", "1 o"]);
    await vi.waitFor(async () => expect(await image()).toBe("new"));
    expect(file.overlays(WORLD)).toHaveLength(1);
  });

  it("stops with its file", async () => {
    const asked = serve({ [B]: kml(point("p")) });
    const file = await load(kml(fresh("b", B)));
    await settled(file);
    file.stop();
    await wait(200);
    expect(asked).toHaveLength(1);
  });

  it("does not count the problems of the old file again", async () => {
    const files = { [B]: kml(point("p", "<styleUrl>#none</styleUrl>")) };
    serve(files);
    const file = await open(kml(fresh("b", B)));
    expect(file.status).toMatchObject({ missingStyles: 1 });
    files[B] = files[B].replace(">p<", ">q<");
    await wait(61);
    await becomes(file, ["0 b (loaded)", "1 q"]);
    expect(file.status).toMatchObject({ missingStyles: 1 });
  });
});
