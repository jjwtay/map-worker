import { gzipSync } from "node:zlib";

import { bytesOf, isZip, openSource, Web } from "@map-worker/toolkit/loading";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

const TEXT = "<gpx>".repeat(20_000);
const { signal } = new AbortController();
const PACKED = new Uint8Array(gzipSync(TEXT));

async function read(data: Blob | string, maxBytes?: number) {
  const onBytes = vi.fn<(count: number) => void>();
  const limit = maxBytes === undefined ? {} : { maxBytes };
  const { chunks, ...more } = await openSource(data, new Web(), { ...limit, onBytes, signal });
  const text = new TextDecoder().decode(await bytesOf(chunks));
  const bytes = onBytes.mock.calls.reduce((sum, [count]) => sum + count, 0);
  return { text, bytes, ...more };
}

const pull = (controller: ReadableStreamDefaultController) =>
  controller.enqueue(new TextEncoder().encode("<gpx>"));

afterEach(() => vi.unstubAllGlobals());

describe("openSource", () => {
  it("reads a file as it is, and counts its bytes", async () => {
    const found = await read(new Blob([TEXT]));
    expect(found).toMatchObject({ text: TEXT, total: 100_000, bytes: 100_000 });
    expect(found.headers).toBeUndefined();
  });

  it("unpacks what gzip made, whatever its name is", async () => {
    const { length } = PACKED;
    const found = await read(new Blob([PACKED]));
    expect(found).toMatchObject({ text: TEXT, total: length, bytes: length });
  });

  it("gives the first bytes, to find out what it is", async () => {
    const { start } = await read(new Blob([Uint8Array.of(0x50, 0x4b, 3, 4, 9)]));
    expect([...start.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect([...(await read(new Blob(["ab"]))).start]).toEqual([97, 98]);
  });

  it("puts the first bytes together when they come one by one", async () => {
    const letters = [..."abcdef"].map((letter) => new TextEncoder().encode(letter));
    const body = new ReadableStream({
      pull: (controller) => {
        const next = letters.shift();
        return next === undefined ? controller.close() : controller.enqueue(next);
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    const { start, text, bytes } = await read("https://a.example/");
    expect([new TextDecoder().decode(start), text, bytes]).toEqual(["abcd", "abcdef", 6]);
  });

  it("has the headers and the length of what comes from the web", async () => {
    const headers = { "Content-Length": "5", Expires: "0" };
    vi.stubGlobal("fetch", async () => new Response("hello", { headers }));
    const found = await read("https://a.example/");
    expect([found.total, found.headers?.get("Expires")]).toEqual([5, "0"]);
    // This is the length of what was sent, and not of what arrives here.
    const packed = { ...headers, "Content-Encoding": "br" };
    vi.stubGlobal("fetch", async () => new Response("hello", { headers: packed }));
    expect((await read("https://a.example/")).total).toBeUndefined();
  });

  it("asks the server again when it has to be new", async () => {
    const fetched = vi.fn(async (_url: string | URL, _init: RequestInit) => new Response("x"));
    vi.stubGlobal("fetch", fetched);
    await openSource("https://a.example/", new Web(), { signal, isAgain: true });
    expect(fetched.mock.calls[0]?.[1]).toMatchObject({ cache: "no-cache" });
  });

  it("fails when it is empty, too large or broken", async () => {
    await expect(read(new Blob([]))).rejects.toThrow("The file is empty");
    await expect(read(new Blob([TEXT]), 99_999)).rejects.toThrow(
      'There are more than 99,999 bytes, which is the "maxBytes" of the plugin',
    );
    // The limit is for what is unpacked.
    await expect(read(new Blob([PACKED]), 99_999)).rejects.toThrow(/more than 99,999 bytes/);
    await expect(read(new Blob([PACKED.slice(0, 60)]))).rejects.toThrow(/cannot be unpacked/);
  });

  it("stops when it is not wanted any more", async () => {
    const stop = new AbortController();
    const cancel = vi.fn();
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ pull, cancel })));
    const { signal: stopped } = stop;
    const { chunks } = await openSource("https://a.example/", new Web(), { signal: stopped });
    const reading = async (): Promise<void> => {
      for await (const _ of chunks) stop.abort();
    };
    await expect(reading()).rejects.toThrow(/abort/i);
    expect(cancel).toHaveBeenCalled();
  });
});

const startOf = async (data: Blob) => (await openSource(data, new Web(), { signal })).start;

describe("isZip", () => {
  it("knows a zip by its first bytes, and not by its name", async () => {
    const zip = zipSync({ "a.xml": strToU8("<a/>") }).slice();
    expect(isZip(await startOf(new File([zip], "a.xml")))).toBe(true);
    expect(isZip(await startOf(new File(["<a/>"], "a.zip")))).toBe(false);
    expect(isZip(new Uint8Array([0x50, 0x4b]))).toBe(false);
  });
});
