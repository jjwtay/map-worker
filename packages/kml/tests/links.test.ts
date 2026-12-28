import { strToU8, zipSync } from "fflate";
import type { KmlNode } from "@map-worker/kml";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoadedFile } from "../src/internal/loaded-file.ts";
import { Web } from "../src/internal/web.ts";

const kml = (content: string): string =>
  `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${content}</Document></kml>`;
const point = (name: string, more = ""): string =>
  `<Placemark><name>${name}</name>${more}<Point><coordinates>1,2</coordinates></Point></Placemark>`;
const link = (name: string, href: string, more = ""): string =>
  `<NetworkLink><name>${name}</name>${more}<Link><href>${href}</href></Link></NetworkLink>`;
const HIDDEN = "<visibility>0</visibility>";
const WORLD = [-180, -90, 180, 90] as const;
const { signal } = new AbortController();
const A = "https://a.example/maps/a.kml";

const styled = (href: string) =>
  `<Style><IconStyle><Icon><href>${href}</href></Icon></IconStyle></Style>`;

const at = (name: string, x: number): string =>
  `<Placemark><name>${name}</name><Point><coordinates>${x},0</coordinates></Point></Placemark>`;

type Files = Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>;

/** Answers downloads with files by their addresses, and keeps what was asked for. */
function serve(files: Files): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(`${url}`);
    const content = files[`${url}`];
    return content === undefined ? new Response("", { status: 404 }) : new Response(content);
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

/** The name of each node, with its depth and the state of its link. */
const rows = (file: LoadedFile): readonly string[] => {
  const visit = ({ node, name, link: state }: KmlNode, depth: number): readonly string[] => [
    `${depth} ${name}${state === undefined ? "" : ` (${state.type})`}`,
    ...file.nodes(node, 0, 9999).nodes.flatMap((child) => visit(child, depth + 1)),
  ];
  return file.nodes(0, 0, 9999).nodes.flatMap((child) => visit(child, 0));
};
const all = (file: LoadedFile, node = 0): readonly KmlNode[] =>
  file.nodes(node, 0, 9999).nodes.flatMap((child) => [child, ...all(file, child.node)]);
const nodeOf = (file: LoadedFile, name: string): KmlNode => {
  const found = all(file).find((node) => node.name === name);
  if (found === undefined) throw new Error(`no node "${name}"`);
  return found;
};
const settled = async (file: LoadedFile): Promise<void> =>
  vi.waitFor(() => expect(all(file).filter((one) => one.link?.type === "loading")).toEqual([]), {
    timeout: 5000,
  });

async function load(
  data: string | Uint8Array<ArrayBuffer>,
  { followsLinks = true, onLinks = () => {}, web = new Web() } = {},
): Promise<LoadedFile> {
  const isAddress = typeof data === "string" && data.startsWith("https:");
  const source = { name: "file", data: isAddress ? data : new Blob([data]) };
  const file = new LoadedFile(source, web, undefined, followsLinks);
  await file.load(() => {}, onLinks);
  await settled(file);
  return file;
}
const show = (file: LoadedFile, name: string, shown: boolean) =>
  file.show(file.node(nodeOf(file, name).node), shown);

describe("network links", () => {
  it("put the other file where the link is, with addresses from the file that has them", async () => {
    const asked = serve({
      [A]: kml(link("b", "sub/b.kml") + point("own")),
      "https://a.example/maps/sub/b.kml": kml(point("in b") + link("c", "../c.kml")),
      "https://a.example/maps/c.kml": kml(point("in c")),
    });
    const file = await load(A);
    expect(rows(file)).toEqual(["0 b (loaded)", "1 in b", "1 c (loaded)", "2 in c", "0 own"]);
    expect(asked).toHaveLength(3);
    expect(await file.shapes(WORLD, signal)).toHaveLength(3);
    expect(file.status).toMatchObject({ type: "loaded", problems: 0 });
    // WFS has them in the same layer, with the same fields.
    expect(await file.store.count({ layer: "file" }, signal)).toBe(3);
  });

  it("give a file that has nothing else its box", async () => {
    serve({ "https://a.example/b.kml": kml(point("p")) });
    const file = await load(kml(link("b", "https://a.example/b.kml")));
    expect(file.box).toEqual([1, 2, 1, 2]);
    expect(nodeOf(file, "b")).toMatchObject({ kind: "folder", shown: "all", shapes: 1 });
  });

  it("read the address of old files, which is in a Url", async () => {
    serve({ "https://a.example/b.kml": kml(point("p")) });
    const old = link("b", "https://a.example/b.kml").replaceAll("Link>", "Url>");
    const file = await load(kml(old.replaceAll("NetworkUrl>", "NetworkLink>")));
    expect(rows(file)).toEqual(["0 b (loaded)", "1 p"]);
  });

  it("load a hidden one only when it is shown", async () => {
    const asked = serve({ "https://a.example/b.kml": kml(point("p") + point("q", HIDDEN)) });
    const onLinks = vi.fn<() => void>();
    const hidden = link("b", "https://a.example/b.kml", HIDDEN);
    const file = await load(kml(`<Folder><name>f</name>${hidden}</Folder>`), { onLinks });
    expect(asked).toEqual([]);
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "waiting" }, shown: "off" });
    // Its folder can be shown too, although there is no shape in it yet.
    expect(nodeOf(file, "f")).toMatchObject({ shown: "off", shapes: 0 });
    show(file, "f", true);
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "loading" }, shown: "all" });
    await settled(file);
    expect(onLinks).toHaveBeenCalled();
    // What the other file itself hides stays hidden.
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "loaded" }, shown: "some", shapes: 2 });
    show(file, "b", false);
    show(file, "b", true);
    await settled(file);
    expect(asked).toHaveLength(1);
  });

  it("hide what comes from a link that was hidden while it was loading", async () => {
    let ready = false;
    vi.stubGlobal("fetch", async () => {
      await vi.waitFor(() => expect(ready).toBe(true));
      return new Response(kml(point("p")));
    });
    const file = new LoadedFile({
      name: "file",
      data: new Blob([kml(link("b", "https://a.example/b.kml"))]),
    });
    await file.load(() => {});
    show(file, "b", false);
    ready = true;
    await settled(file);
    expect(nodeOf(file, "b")).toMatchObject({ shown: "off", shapes: 1 });
    expect(await file.shapes(WORLD, signal)).toEqual([]);
  });

  it("wait with one that has a region, which can be one of thousands", async () => {
    const asked = serve({ "https://a.example/b.kml": kml(point("p")) });
    const region = `<Region><LatLonAltBox><north>1</north><south>0</south><east>1</east><west>0</west></LatLonAltBox></Region>`;
    const file = await load(kml(link("b", "https://a.example/b.kml", region)));
    expect(asked).toEqual([]);
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "waiting" }, shown: "off" });
  });

  it("find other files of the same archive, with their styles and images", async () => {
    const shared = "<styleUrl>../styles.kml#s</styleUrl>";
    const icon = `<Style id="s"><IconStyle><Icon><href>i.png</href></Icon></IconStyle></Style>`;
    const overlay = `<GroundOverlay><name>o</name><Icon><href>o.png</href></Icon><LatLonBox>
      <north>1</north><south>0</south><east>1</east><west>0</west></LatLonBox></GroundOverlay>`;
    const file = await load(
      new Uint8Array(
        zipSync({
          "doc.kml": strToU8(kml(link("b", "sub/b.kml"))),
          "styles.kml": strToU8(kml(icon)),
          "i.png": strToU8("icon"),
          "sub/b.kml": strToU8(kml(point("p", shared) + overlay)),
          "sub/o.png": strToU8("overlay"),
          "o.png": strToU8("wrong"),
        }),
      ),
    );
    expect(rows(file)).toEqual(["0 b (loaded)", "1 p", "1 o"]);
    expect(file.status).toMatchObject({ missingStyles: 0 });
    const [{ rule = -1 } = {}] = await file.shapes(WORLD, signal);
    const textOf = async (href = "") => {
      await new Promise<void>((resolve) => file.images.get(href, resolve));
      const found = file.images.get(href, () => {});
      return found.type === "ready" ? found.blob.text() : found;
    };
    expect(await textOf(file.icons.get(rule)?.href)).toBe("icon");
    expect(await textOf(file.overlays(WORLD)[0]?.href)).toBe("overlay");
  });

  it("load images of a linked archive and of a linked file from where these are", async () => {
    const asked = serve({
      "https://a.example/z.kmz": new Uint8Array(
        zipSync({
          "doc.kml": strToU8(kml(point("p", styled("i.png")))),
          "i.png": strToU8("in archive"),
        }),
      ),
      "https://b.example/x/b.kml": kml(point("q", styled("i.png"))),
      "https://b.example/x/i.png": "on web",
    });
    const file = await load(
      kml(link("z", "https://a.example/z.kmz") + link("b", "https://b.example/x/b.kml")),
    );
    const texts = await Promise.all(
      [...file.icons.values()].map(async ({ href }) => {
        await new Promise<void>((resolve) => file.images.get(href, resolve));
        const found = file.images.get(href, () => {});
        return found.type === "ready" ? found.blob.text() : found;
      }),
    );
    expect(texts.toSorted()).toEqual(["in archive", "on web"]);
    expect(asked).toContain("https://b.example/x/i.png");
  });

  it("say why one failed, which is no failure of the file", async () => {
    serve({ "https://a.example/bad.kml": "<html>no</html>" });
    const file = await load(
      kml(
        link("gone", "https://a.example/gone.kml") +
          link("bad", "https://a.example/bad.kml") +
          link("near", "near.kml") +
          link("strange", "javascript:alert(1)") +
          link("archive", "http://archive-7/a.kml") +
          point("p"),
      ),
    );
    expect(file.status.type).toBe("loaded");
    const messageOf = (name: string) => {
      const { link: state } = nodeOf(file, name);
      return state?.type === "failed" ? state.message : state?.type;
    };
    expect(messageOf("gone")).toMatch(/404/);
    expect(messageOf("bad")).not.toBe("loaded");
    expect(messageOf("near")).toMatch(/near\.kml.*KMZ/);
    expect(messageOf("strange")).toMatch(/cannot be loaded/);
    expect(messageOf("archive")).toMatch(/no file/);
    expect(await file.shapes(WORLD, signal)).toHaveLength(1);
  });

  it("try one that failed again when it is shown again, or with another proxy", async () => {
    const files: Record<string, string> = {};
    serve(files);
    const file = await load(kml(link("b", "https://a.example/b.kml")));
    expect(nodeOf(file, "b")).toMatchObject({ link: { type: "failed" }, shown: "all" });
    show(file, "b", false);
    show(file, "b", true);
    await settled(file);
    expect(nodeOf(file, "b").link?.type).toBe("failed");
    files["https://a.example/b.kml"] = kml(point("p"));
    expect(file.retryLinks()).toBe(true);
    await settled(file);
    expect(rows(file)).toEqual(["0 b (loaded)", "1 p"]);
    expect(file.retryLinks()).toBe(false);
  });

  it("are not followed back to a file that they are in", async () => {
    const asked = serve({
      [A]: kml(link("b", "b.kml")),
      "https://a.example/maps/b.kml": kml(link("again", "a.kml#x") + link("self", "b.kml")),
    });
    const file = await load(A);
    expect(rows(file)).toEqual(["0 b (loaded)", "1 again (failed)", "1 self (failed)"]);
    expect(nodeOf(file, "again").link).toMatchObject({ message: expect.stringMatching(/back/) });
    expect(asked).toHaveLength(2);
  });

  it("are not followed further than 5 levels", async () => {
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const number = Number(/(\d+)\.kml/.exec(`${url}`)?.[1]);
      return new Response(kml(link(`to ${number + 1}`, `${number + 1}.kml`)));
    });
    const file = await load("https://a.example/0.kml");
    expect(rows(file).at(-1)).toBe("5 to 6 (failed)");
    expect(nodeOf(file, "to 6").link).toMatchObject({ message: expect.stringMatching(/levels/) });
  });

  it("load no more than 100 files", async () => {
    const asked = serve({});
    const many = Array.from({ length: 110 }, (_, index) =>
      link(`l${index}`, `https://a.example/${index}.kml`),
    ).join("");
    const file = await load(kml(many));
    expect(asked).toHaveLength(100);
    expect(nodeOf(file, "l109").link).toMatchObject({ message: expect.stringMatching(/100/) });
  });

  it("are left out when they are turned off", async () => {
    const asked = serve({});
    const file = await load(kml(link("b", "https://a.example/b.kml")), { followsLinks: false });
    expect(asked).toEqual([]);
    expect(rows(file)).toEqual(["0 b"]);
    expect(nodeOf(file, "b")).toMatchObject({ kind: "other", shown: "none" });
  });

  it("keep each feature with its box when several files are read at once", async () => {
    const files: Record<string, string> = {};
    for (let index = 0; index < 6; index += 1) {
      files[`https://a.example/${index}.kml`] = kml(
        Array.from({ length: 900 }, (_, place) => at(`${index}-${place}`, index * 10)).join(""),
      );
    }
    serve(files);
    const file = await load(
      kml(
        Object.keys(files)
          .map((href) => link(href, href))
          .join(""),
      ),
    );
    for (const [index, href] of Object.keys(files).entries()) {
      const { node } = nodeOf(file, href);
      expect(file.boxOf(file.tree.shapesIn(file.node(node)))).toEqual([
        index * 10,
        0,
        index * 10,
        0,
      ]);
    }
  });
});
