import { Web } from "@map-worker/toolkit/loading";
import { type Attributes, writeShapefile } from "@shapefile-ts/parser";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findFiles } from "../src/internal/files.ts";
import type { ShapefileData } from "../src/types.ts";
import { namesOf, serveRanges } from "./range-server.ts";

const { signal } = new AbortController();

function shapefile(attributes: Attributes = { NAME: "Null" }) {
  const shape = { type: "point", x: 0, y: 0 } as const;
  const { files } = writeShapefile({ records: [{ shape, attributes }] });
  return { shp: new Uint8Array(files.shp ?? []), dbf: new Uint8Array(files.dbf) };
}
const { shp, dbf } = shapefile();
const file = (name: string, bytes: Uint8Array): File => new File([bytes.slice()], name);

/** A server with these files, and what was asked of it. */
function serve(
  files: Readonly<Record<string, Uint8Array | Response | undefined>>,
  missing = () => new Response("", { status: 404 }),
) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: URL | string) => {
    asked.push(`${url}`);
    const found = files[`${url}`.replace("https://a.example/", "")];
    return found instanceof Response
      ? found
      : found === undefined
        ? missing()
        : new Response(found.slice(), { headers: { "Content-Length": `${found.length}` } });
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

/** What some servers answer with for whatever is not there. */
const page = () =>
  new Response("<!doctype html>", { headers: { "Content-Type": "text/html; charset=utf-8" } });

const sizesOf = (found: object) =>
  Object.fromEntries(
    Object.entries(found).map(([extension, one]: [string, unknown]) => [
      extension,
      one instanceof Blob ? one.size : one instanceof Uint8Array ? one.length : "in parts",
    ]),
  );

async function find(
  data: ShapefileData["data"],
  { path, maxBytes = 1_000_000 }: { path?: string; maxBytes?: number } = {},
) {
  const progress: (readonly [number, number | undefined])[] = [];
  const files = await findFiles({ data, ...(path !== undefined && { path }) }, new Web(), {
    maxBytes,
    onBytes: (bytes, total) => progress.push([bytes, total]),
    signal,
  });
  const { shapes, isWhole, table } = files;
  const load = async () => sizesOf(await table());
  return { sizes: { ...sizesOf(shapes), ...(isWhole && (await load())) }, isWhole, load, progress };
}

describe("the files of a layer", () => {
  it("are those beside the .shp on a server, as far as there are any", async () => {
    const asked = serve({ "x/ROADS.SHP?v=1": shp, "x/ROADS.DBF?v=1": dbf });
    const { sizes, progress } = await find("https://a.example/x/ROADS.SHP?v=1");
    expect(sizes).toEqual({ shp: shp.length, dbf: dbf.length });
    expect(asked.toSorted()).toEqual(
      ["CPG", "DBF", "PRJ", "QIX", "SHP", "SHX"].map(
        (end) => `https://a.example/x/ROADS.${end}?v=1`,
      ),
    );
    expect(progress.at(-1)).toEqual([shp.length + dbf.length, shp.length + dbf.length]);
  });

  it("are read in parts when they are large, and the table when it is asked for", async () => {
    const large = { bytes: new Uint8Array(1_500_000) };
    const small = { bytes: new Uint8Array(200) };
    const served = {
      "a.shp": large,
      "a.shx": small,
      "a.qix": small,
      "a.dbf": large,
      "a.cpg": small,
    };
    const asked = serveRanges(served);
    const { sizes, isWhole, load } = await find("https://a.example/a.shp");
    expect(isWhole).toBe(false);
    expect(sizes).toEqual({ shp: "in parts", shx: 200, qix: 200 });
    expect(namesOf(asked)).toEqual(["a.prj", "a.qix", "a.shp", "a.shx"]);
    expect(await load()).toEqual({ dbf: "in parts", cpg: 200 });
    // Another index is only asked for when there is no .qix.
    const others = serveRanges({ ...served, "a.qix": undefined, "a.sbn": small });
    expect((await find("https://a.example/a.shp")).sizes).toEqual({
      shp: "in parts",
      shx: 200,
      sbn: 200,
    });
    expect(namesOf(others)).toContain("a.sbn");
  });

  it("are loaded whole without a .shx, or from a server without parts", async () => {
    const large = { bytes: new Uint8Array(1_500_000) };
    const maxBytes = 2_000_000;
    const url = "https://a.example/a.shp";
    serveRanges({ "a.shp": large });
    expect(await find(url, { maxBytes })).toMatchObject({
      isWhole: true,
      sizes: { shp: 1_500_000 },
    });
    serveRanges({ "a.shp": large, "a.shx": large }, { hasRanges: false });
    expect(await find(url, { maxBytes: 4_000_000 })).toMatchObject({ isWhole: true });
    await expect(find(url, { maxBytes })).rejects.toThrow(/maxBytes/);
    // The limit is not for what is read in parts.
    serveRanges({ "a.shp": large, "a.shx": { bytes: new Uint8Array(200) } });
    expect(await find(url, { maxBytes: 1000 })).toMatchObject({ isWhole: false });
  });

  it("are not the page that some servers give for what is not there", async () => {
    serve({ "roads.shp": shp }, page);
    expect((await find("https://a.example/roads.shp")).sizes).toEqual({ shp: shp.length });
    await expect(find("https://a.example/other.shp")).rejects.toThrow(/web page/);
  });

  it("fail when the .shp is missing, or another one cannot be asked for", async () => {
    serve({});
    await expect(find("https://a.example/roads.shp")).rejects.toThrow(/status 404/);
    // Without a .prj that is there, the shapes would be in the wrong place.
    serve({ "roads.shp": shp, "roads.prj": new Response("", { status: 500 }) });
    await expect(find("https://a.example/roads.shp")).rejects.toThrow(/roads\.prj.*status 500/);
  });

  it("are in a zip, whatever its name is", async () => {
    const zip = zipSync({ "a/roads.shp": shp, "a/roads.dbf": dbf, "a/readme.txt": strToU8("Hi") });
    serve({ "download?id=3": zip });
    const expected = { shp: shp.length, dbf: dbf.length };
    expect((await find("https://a.example/download?id=3")).sizes).toEqual(expected);
    expect((await find(new Blob([zip.slice()]))).sizes).toEqual(expected);
    expect((await find([file("roads.zip", zip)])).sizes).toEqual(expected);
  });

  it("are those of one shapefile, which a path chooses", async () => {
    const other = shapefile({ NAME: "Another", LONG: "x".repeat(50) }).dbf;
    const files = { "roads.shp": shp, "roads.dbf": dbf, "b/Towns.shp": shp, "b/towns.dbf": other };
    const zip = new Blob([zipSync({ ...files, "__MACOSX/b/._Towns.shp": strToU8("x") }).slice()]);
    await expect(find(zip)).rejects.toThrow(/"roads", "b\/Towns"/);
    expect((await find(zip, { path: "b/towns" })).sizes.dbf).toBe(other.length);
    expect((await find(zip, { path: "b/Towns.shp" })).sizes.dbf).toBe(other.length);
    await expect(find(zip, { path: "rivers" })).rejects.toThrow(/no "rivers".*"roads"/);
    const list = Object.entries(files).map(([name, bytes]) => file(name.replace("b/", ""), bytes));
    expect((await find(list, { path: "towns" })).sizes.dbf).toBe(other.length);
  });

  it("can be a .shp alone", async () => {
    expect((await find(new Blob([shp.slice()]))).sizes).toEqual({ shp: shp.length });
  });

  it("of the user stay where they are when they are large", async () => {
    const large = file("a.shp", new Uint8Array(51_000_000));
    const { isWhole, sizes } = await find([large, file("a.shx", dbf)], { maxBytes: 1000 });
    expect(isWhole).toBe(false);
    expect(sizes).toEqual({ shp: 51_000_000, shx: dbf.length });
  });

  it("have to be there", async () => {
    const text = strToU8("<html>no");
    serve({ "x.geojson": text });
    await expect(find("https://a.example/x.geojson")).rejects.toThrow(/neither a \.shp nor a zip/);
    await expect(find(new Blob([]))).rejects.toThrow(/empty/);
    await expect(find([])).rejects.toThrow(/no \.shp/);
    await expect(find([file("roads.dbf", dbf)])).rejects.toThrow(/no \.shp/);
    await expect(find(new Blob([zipSync({ "a.txt": text }).slice()]))).rejects.toThrow(/no \.shp/);
  });

  it("are not larger than they may be", async () => {
    serve({ "roads.shp": shp, "roads.dbf": dbf });
    const maxBytes = shp.length + dbf.length - 1;
    await expect(find("https://a.example/roads.shp", { maxBytes })).rejects.toThrow(/maxBytes/);
    await expect(find([file("roads.shp", shp)], { maxBytes: 100 })).rejects.toThrow(/maxBytes/);
    // A zip says little about how large its files are.
    const large = new Uint8Array(500_000);
    const zip = new Blob([zipSync({ "a.shp": shp, "a.dbf": large }).slice()]);
    expect(zip.size).toBeLessThan(5000);
    await expect(find(zip, { maxBytes: 400_000 })).rejects.toThrow(/maxBytes/);
  });
});
