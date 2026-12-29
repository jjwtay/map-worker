import { Web } from "@map-worker/toolkit/loading";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FileChanged, openRemote, type RemoteOptions } from "../src/internal/remote-file.ts";
import { type Served, serveRanges } from "./range-server.ts";

const { signal } = new AbortController();
const URL_OF_FILE = "https://a.example/large.shp";
const bytes = Uint8Array.from({ length: 5000 }, (_, i) => i % 251);
afterEach(() => vi.unstubAllGlobals());

const refuse = (): never => {
  throw new RangeError("too large");
};

async function open(more: Partial<RemoteOptions> = {}) {
  const read = { bytes: 0 };
  const onBytes = (count: number) => void (read.bytes += count);
  const options = { firstBytes: 1000, isNeeded: true, onBytes, signal, ...more };
  return { file: await openRemote(URL_OF_FILE, new Web(), options), read };
}
async function openLarge(more?: Partial<RemoteOptions>) {
  const { file, read } = await open(more);
  if (typeof file !== "function") {
    throw new TypeError("it was read whole");
  }
  return { file, read };
}

describe("a file on a server", () => {
  it("comes with one request when it is small", async () => {
    const asked = serveRanges({ "large.shp": { bytes } });
    expect((await open({ firstBytes: 5001 })).file).toEqual(bytes);
    expect(asked).toHaveLength(1);
  });

  it("is read in parts when it is large, and its beginning only once", async () => {
    const asked = serveRanges({ "large.shp": { bytes } });
    const { file, read } = await openLarge();
    expect(await file(100, 50, null)).toEqual(bytes.slice(100, 150));
    expect(asked).toHaveLength(1);
    expect(await file(990, 50, signal)).toEqual(bytes.slice(990, 1040));
    // The end of the file, and what is after it.
    expect(await file(4990, 50, null)).toEqual(bytes.slice(4990));
    expect(await file(6000, 50, null)).toEqual(new Uint8Array(0));
    expect(asked.map(({ range }) => range)).toEqual([
      "bytes=0-999",
      "bytes=990-1039",
      "bytes=4990-5039",
      "bytes=6000-6049",
    ]);
    expect(read.bytes).toBe(1000 + 50 + 10);
  });

  it("comes whole from a server that has no parts, up to a limit", async () => {
    serveRanges({ "large.shp": { bytes } }, { hasRanges: false });
    expect((await open()).file).toEqual(bytes);
    await expect(open({ onBytes: refuse })).rejects.toThrow("too large");
  });

  it("can be missing", async () => {
    serveRanges({});
    expect((await open({ isNeeded: false })).file).toBeUndefined();
    await expect(open()).rejects.toThrow(/status 404/);
  });

  it("is noticed when it changes while it is read", async () => {
    const served: Served = { bytes };
    serveRanges({ "large.shp": served });
    const { file } = await openLarge();
    served.modified = "Mon, 28 Dec 2026 11:00:00 GMT";
    await expect(file(2000, 10, null)).rejects.toThrow(FileChanged);
  });

  it("does not become whole later on", async () => {
    serveRanges({ "large.shp": { bytes } });
    const { file } = await openLarge();
    serveRanges({ "large.shp": { bytes } }, { hasRanges: false });
    await expect(file(2000, 10, null)).rejects.toThrow(FileChanged);
  });

  it("says why it cannot be read", async () => {
    serveRanges({ "large.shp": { bytes } });
    const { file } = await openLarge();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(file(2000, 10, null)).rejects.toThrow(/large\.shp.*status 503/);
  });

  it("is not read on when the layer is gone, or the image is not needed", async () => {
    serveRanges({ "large.shp": { bytes } });
    const layer = new AbortController();
    const { file } = await openLarge({ signal: layer.signal });
    await expect(file(2000, 10, AbortSignal.abort(new Error("image")))).rejects.toThrow("image");
    layer.abort(new Error("layer"));
    await expect(file(2000, 10, null)).rejects.toThrow("layer");
  });
});
