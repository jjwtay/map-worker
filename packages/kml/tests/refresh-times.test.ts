import { describe, expect, it } from "vitest";

import { delayOf, expiryOf } from "../src/internal/refresh-times.ts";

const interval = (seconds: number) => ({ mode: "onInterval", interval: seconds }) as const;
const expiryIn = (headers: Record<string, string>) => expiryOf(new Headers(headers), 1000);

describe("the time until a link is refreshed", () => {
  const expire = { mode: "onExpire" } as const;

  it("is the interval of the link, but never very short", () => {
    expect(delayOf(interval(600), {}, 0, false)).toBe(600_000);
    expect(delayOf(interval(0.1), {}, 0, false)).toBe(10_000);
    expect(delayOf(interval(-5), {}, 0, false)).toBe(10_000);
  });

  it("is not shorter than the server allows", () => {
    expect(delayOf(interval(30), { least: 60 }, 0, false)).toBe(60_000);
  });

  it("ends when the file expires", () => {
    expect(delayOf(expire, { expires: 500_000 }, 100_000, false)).toBe(400_000);
    expect(delayOf(expire, { expires: 0 }, 100_000, false)).toBe(60_000);
    expect(delayOf(expire, {}, 0, false)).toBeUndefined();
    expect(delayOf(expire, {}, 0, true)).toBe(60_000);
  });

  it("fits into a timer, which would end at once otherwise", () => {
    expect(delayOf(interval(1e9), {}, 0, false)).toBe(2 ** 31 - 1);
    expect(delayOf(expire, { expires: Infinity }, 0, false)).toBe(2 ** 31 - 1);
  });
});

describe("when an answer expires", () => {
  it("is in its headers", () => {
    expect(expiryIn({ "Cache-Control": "public, max-age=60", Expires: "0" })).toBe(61_000);
    expect(expiryIn({ Expires: "Thu, 01 Jan 1970 00:10:00 GMT" })).toBe(600_000);
    expect(expiryIn({ Expires: "0" })).toBe(1000);
    expect(expiryIn({ "Cache-Control": "no-store" })).toBe(1000);
    expect(expiryIn({})).toBeUndefined();
  });
});
