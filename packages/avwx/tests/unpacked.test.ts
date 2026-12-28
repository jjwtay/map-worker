import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { textOf } from "../src/internal/unpacked.ts";

describe("textOf", () => {
  it("unpacks what is packed, and leaves alone what a proxy has unpacked", async () => {
    const text = "<a>Curaçao</a>";
    expect(await textOf(new Uint8Array(gzipSync(text)))).toBe(text);
    expect(await textOf(new TextEncoder().encode(text))).toBe(text);
  });

  it("fails when a packed file is cut off", async () => {
    const packed = new Uint8Array(gzipSync("a".repeat(1000)));
    await expect(textOf(packed.slice(0, -10))).rejects.toThrow();
  });
});
