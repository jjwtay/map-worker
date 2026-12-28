import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cacheConfig } from "../src/internal/cache-config.ts";
import { lruCache } from "../src/internal/server/lru-cache.ts";

beforeEach(() => vi.stubGlobal("ImageBitmap", vi.fn()));
afterEach(() => vi.unstubAllGlobals());

const image = (bytes: number, isAhead = false) => ({
  image: new Blob(),
  bytes,
  layers: [],
  crs: "EPSG:3857",
  bbox: [0, 0, 1, 1] as const,
  ...(isAhead && { isAhead }),
});
const keysOf = (cache: ReturnType<typeof lruCache>): readonly string[] =>
  [...cache.entries()].map(([key]) => key);

describe("the cache of the core", () => {
  it("keeps images that were drawn ahead up to a limit of their own", () => {
    const cache = lruCache(100, 20);
    cache.set("seen", image(10));
    for (const key of ["a", "b", "c"]) cache.set(key, image(10, true));
    expect(keysOf(cache)).toEqual(["seen", "b", "c"]);
    // One that is too large does not drive out the others.
    cache.set("large", image(30, true));
    expect(keysOf(cache)).toEqual(["seen", "b", "c"]);
  });

  it("counts one that is asked for as any other", () => {
    const cache = lruCache(100, 20);
    cache.set("a", image(10, true));
    cache.set("b", image(10, true));
    expect(cache.get("a")).toMatchObject({ bytes: 10 });
    cache.set("c", image(10, true));
    expect(keysOf(cache)).toEqual(["b", "a", "c"]);
    cache.set("d", image(10, true));
    expect(keysOf(cache)).toEqual(["a", "c", "d"]);
    cache.delete("c");
    cache.set("e", image(10, true));
    expect(keysOf(cache)).toEqual(["a", "d", "e"]);
  });

  it("still has one limit for all of them", () => {
    const cache = lruCache(30, 20);
    cache.set("old", image(10));
    cache.set("new", image(10));
    cache.set("a", image(10, true));
    cache.set("b", image(10, true));
    expect(keysOf(cache)).toEqual(["new", "a", "b"]);
  });
});

describe("the options of the cache", () => {
  it("have a quarter for what is drawn ahead, unless they say something else", () => {
    expect(cacheConfig({})).toEqual({ maxBytes: 2 ** 28, maxAheadBytes: 2 ** 26 });
    expect(cacheConfig({ maxBytes: 100 })).toEqual({ maxBytes: 100, maxAheadBytes: 25 });
    expect(cacheConfig({ maxBytes: 100, maxAheadBytes: 0 })).toMatchObject({ maxAheadBytes: 0 });
    for (const maxAheadBytes of [-1, 101, Number.NaN]) {
      expect(() => cacheConfig({ maxBytes: 100, maxAheadBytes })).toThrow(/maxAheadBytes/);
    }
  });
});
