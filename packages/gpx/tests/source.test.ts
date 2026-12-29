import { gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vitest";

import { openSource } from "../src/internal/source.ts";
import { Web } from "../src/internal/web.ts";

const TEXT = "<gpx>".repeat(20_000);
const { signal } = new AbortController();

async function read(data: Blob, maxBytes = 1_000_000) {
  const onBytes = vi.fn();
  const { chunks, total } = await openSource(data, new Web(), { maxBytes, onBytes, signal });
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });
  }
  const bytes = onBytes.mock.calls.reduce((sum, [count]) => sum + Number(count), 0);
  return { text, total, bytes };
}

describe("the source of a file", () => {
  it("is read as it is", async () => {
    expect(await read(new Blob([TEXT]))).toEqual({ text: TEXT, total: 100_000, bytes: 100_000 });
  });

  it("is unpacked when it is compressed, whatever its name is", async () => {
    const packed = new Uint8Array(gzipSync(TEXT));
    const { length } = packed;
    expect(await read(new Blob([packed]))).toEqual({ text: TEXT, total: length, bytes: length });
  });

  it("fails when it is empty, too large or a broken archive", async () => {
    await expect(read(new Blob([]))).rejects.toThrow("The file is empty");
    await expect(read(new Blob([TEXT]), 99_999)).rejects.toThrow(/more than 99,999 bytes/);
    const packed = new Uint8Array(gzipSync(TEXT));
    await expect(read(new Blob([packed]), 99_999)).rejects.toThrow(/more than 99,999 bytes/);
    await expect(read(new Blob([packed.slice(0, 60)]))).rejects.toThrow(/cannot be unpacked/);
  });

  it("stops when it is not wanted any more", async () => {
    const stop = new AbortController();
    const cancel = vi.fn();
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            pull: (controller) => controller.enqueue(new TextEncoder().encode("<gpx>")),
            cancel,
          }),
        ),
    );
    const { chunks } = await openSource("https://a.example/", new Web(), {
      maxBytes: 1e6,
      onBytes: () => {},
      signal: stop.signal,
    });
    const reading = async (): Promise<void> => {
      for await (const _ of chunks) stop.abort();
    };
    await expect(reading()).rejects.toThrow(/abort/i);
    expect(cancel).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
