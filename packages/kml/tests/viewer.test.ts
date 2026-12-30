import type { KmlNode, KmlNodes } from "@map-worker/kml";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isPublic } from "../examples/viewer/dev-proxy.ts";
import { fileNameOf, originalOf } from "../examples/viewer/page/original.ts";
import { Tree } from "../examples/viewer/page/tree.ts";

const { signal } = new AbortController();

afterEach(() => vi.unstubAllGlobals());

/** What is in a file: names, with what is in them. */
type Content = readonly (string | readonly [name: string, open: boolean, content: Content])[];

/** Gives nodes as the worker does, and counts how many. */
function fakeWorker(content: Content) {
  const all: ({ readonly node: KmlNode; readonly inside: readonly number[] } | undefined)[] = [];
  const add = (name: string, open: boolean, inside: Content): number => {
    const id = all.length;
    const kind = inside.length > 0 ? "folder" : "point";
    const node = { node: id, name, kind, shown: "all", shapes: 1, open } as const;
    all.push({ node: { ...node, children: inside.length }, inside: [] });
    const ids = inside.map((one) => (typeof one === "string" ? add(one, false, []) : add(...one)));
    all[id] = { node: { ...node, children: inside.length }, inside: ids };
    return id;
  };
  add("file", true, content);
  const given = { most: 0 };
  const ask = async (from: { node: number; offset: number; limit: number }): Promise<KmlNodes> => {
    const found = all[from.node];
    if (found === undefined) throw new Error("no node");
    const nodes = found.inside
      .slice(from.offset, from.offset + from.limit)
      .flatMap((id) => all[id]?.node ?? []);
    given.most = Math.max(given.most, nodes.length);
    return { parent: found.node, nodes };
  };
  /** Puts more into a node, as a link that was loaded does. */
  const more = (name: string, inside: Content): void => {
    const at = idOf(name);
    const ids = inside.map((one) => (typeof one === "string" ? add(one, false, []) : add(...one)));
    const before = all[at];
    if (before === undefined) throw new Error("no node");
    const now = [...before.inside, ...ids];
    all[at] = { node: { ...before.node, children: now.length }, inside: now };
  };
  /** Puts nodes that are there into a node, instead of what it had, as a refresh does. */
  const reorder = (name: string, now: readonly string[]): void => {
    const at = idOf(name);
    const before = all[at];
    if (before === undefined) throw new Error("no node");
    for (const id of before.inside) {
      if (!now.some((one) => idOf(one) === id)) delete all[id];
    }
    all[at] = { node: { ...before.node, children: now.length }, inside: now.map(idOf) };
  };
  const idOf = (name: string) => all.findIndex((one) => one?.node.name === name);
  return { ask, given, idOf, more, reorder };
}

const LOADED = {
  type: "loaded",
  milliseconds: 1,
  features: 9,
  problems: 0,
  missingStyles: 0,
} as const;

function start(content: Content) {
  const worker = fakeWorker(content);
  const tree = new Tree(worker.ask);
  tree.add("f");
  tree.setStatus("f", LOADED);
  const names = async (offset = 0, limit = 100) =>
    (await tree.rows(offset, limit)).rows.map(({ depth, name }) => `${depth}${name}`);
  const setOpen = (name: string, open: boolean) =>
    tree.setOpen({ layer: "f", node: worker.idOf(name) }, open);
  return { ...worker, tree, names, setOpen };
}

describe("the rows of the tree", () => {
  const CONTENT: Content = [["a", true, ["a1", "a2"]], ["b", false, [["c", true, ["c1"]]]], "p"];

  it("grow when a link in them was loaded", async () => {
    const { tree, names, more } = start(["p", ["b", true, []]]);
    expect(await names()).toEqual(["0file", "1p", "1b"]);
    more("b", ["b1", "b2"]);
    tree.linksChanged("f");
    expect(await names()).toEqual(["0file", "1p", "1b", "2b1", "2b2"]);
    more("b", ["b3"]);
    tree.linksChanged("f");
    expect(await names()).toEqual(["0file", "1p", "1b", "2b1", "2b2", "2b3"]);
  });

  it("stay open where they are now when a link was refreshed", async () => {
    const { tree, names, reorder, setOpen } = start([
      ["a", true, ["a1"]],
      ["b", false, [["c", true, ["c1"]]]],
      ["d", true, ["d1"]],
      "p",
    ]);
    setOpen("b", true);
    expect(await names()).toEqual(["0file", "1a", "2a1", "1b", "2c", "3c1", "1d", "2d1", "1p"]);
    reorder("file", ["p", "d", "b"]);
    tree.linksChanged("f");
    // This is asked for from the middle, so the rows above have to be right without being seen.
    expect(await names(3, 3)).toEqual(["2d1", "1b", "2c"]);
    expect(await names()).toEqual(["0file", "1p", "1d", "2d1", "1b", "2c", "3c1"]);
  });

  it("are asked for again when a refresh came in between", async () => {
    const worker = fakeWorker([["a", true, ["a1"]], "p"]);
    let tree: Tree | undefined;
    let isFirst = true;
    tree = new Tree(async (from) => {
      if (from.node === worker.idOf("a") && isFirst) {
        isFirst = false;
        worker.reorder("file", ["p"]);
        tree?.linksChanged("f");
      }
      return worker.ask(from);
    });
    tree.add("f");
    tree.setStatus("f", LOADED);
    const { rows } = await tree.rows(0, 9);
    expect(rows.map(({ name }) => name)).toEqual(["file", "p"]);
  });

  it("are those of what is open, at first as the file says", async () => {
    const { tree, names, setOpen } = start(CONTENT);
    expect(await names()).toEqual(["0file", "1a", "2a1", "2a2", "1b", "1p"]);
    setOpen("b", true);
    expect(await names()).toEqual(["0file", "1a", "2a1", "2a2", "1b", "2c", "3c1", "1p"]);
    setOpen("a", false);
    expect(await names()).toEqual(["0file", "1a", "1b", "2c", "3c1", "1p"]);
    expect((await tree.rows(0, 2)).total).toBe(6);
    setOpen("file", false);
    expect(await tree.rows(0, 9)).toMatchObject({ total: 1, rows: [{ open: false }] });
  });

  it("are the same in every part", async () => {
    const { names, setOpen } = start(CONTENT);
    setOpen("b", true);
    const all = await names();
    for (let offset = 0; offset <= all.length; offset += 1) {
      for (let limit = 0; limit <= all.length; limit += 1) {
        expect(await names(offset, limit)).toEqual(all.slice(offset, offset + limit));
      }
    }
  });

  it("open a folder that is alone in its file", async () => {
    expect(await start([["a", false, ["a1"]]]).names()).toEqual(["0file", "1a", "2a1"]);
  });

  it("are asked for only as far as they can be seen", async () => {
    const many = Array.from({ length: 20_000 }, (_, index) => `p${index}`);
    const { tree, names, given } = start([["many", true, many]]);
    expect((await tree.rows(0, 20)).total).toBe(20_002);
    expect(await names(10_002, 2)).toEqual(["2p10000", "2p10001"]);
    expect(given.most).toBeLessThanOrEqual(20);
  });

  it("have the last file at the top", async () => {
    const { tree, names } = start(["p"]);
    tree.add("g");
    expect((await tree.rows(0, 9)).rows.map(({ layer, node }) => `${layer}${node}`)).toEqual([
      "g0",
      "g1",
      "f0",
      "f1",
    ]);
    tree.remove("g");
    expect(await names()).toEqual(["0file", "1p"]);
  });
});

describe("a file to be saved", () => {
  it.each([
    ["Census blocks of New York", false, "census-blocks-of-new-york.kml"],
    ["Google's KML samples", true, "googles-kml-samples.kmz"],
    ["Zürich.kml", true, "zurich.kmz"],
    ["東京", false, "東京.kml"],
    ["../..", false, "file.kml"],
  ])("has a name that Google Earth knows: %s", (name, isKmz, expected) => {
    expect(fileNameOf(name, isKmz)).toBe(expected);
  });

  it("is a KMZ when its content is one, and says how far it is", async () => {
    const content = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
    vi.stubGlobal("location", new URL("https://maps.example/"));
    const headers = { "Content-Length": "5" };
    const fetched = vi.fn(async (_url: string) => new Response(content, { headers }));
    vi.stubGlobal("fetch", fetched);
    const onProgress = vi.fn();
    const source = { title: "A b", data: "https://a.example/x" };
    const { name, file } = await originalOf(source, "/p?url={url}", onProgress, signal);
    expect(name).toBe("a-b.kmz");
    expect(fetched.mock.calls[0]?.[0]).toBe("/p?url=https%3A%2F%2Fa.example%2Fx");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(content);
    expect(onProgress).toHaveBeenLastCalledWith(5, 5);
  });
});

describe("the proxy for development", () => {
  it.each(["8.8.8.8", "185.199.108.133", "2606:50c0:8000::153"])("may ask %s", (address) =>
    expect(isPublic(address)).toBe(true),
  );
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fd00::1",
    "2002:7f00:1::",
    "localhost",
  ])("may not ask %s", (address) => expect(isPublic(address)).toBe(false));
});
