import { afterEach, describe, expect, it, vi } from "vitest";

import { Web } from "../src/internal/web.ts";

const { signal } = new AbortController();
const PROXY = "https://p.example/?url={url}";

/** Answers every download, and keeps the addresses. */
function fakeFetch(answer: () => Response | Promise<Response> = () => new Response("ok")) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(`${url}`);
    return answer();
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe("Web", () => {
  it("loads from other sites through the proxy, and from its own directly", async () => {
    const asked = fakeFetch();
    const web = new Web({ proxy: PROXY });
    await web.get("https://a.example/x.xml", signal);
    await web.get("/own.xml", signal);
    await new Web().get("https://a.example/x.xml", signal);
    expect(asked).toEqual([
      "https://p.example/?url=https%3A%2F%2Fa.example%2Fx.xml",
      "http://localhost/own.xml",
      "https://a.example/x.xml",
    ]);
  });

  it("uses an own fetcher for other sites", async () => {
    const asked = fakeFetch();
    const fetcher = vi.fn(async () => new Response("mine"));
    const web = new Web({ fetcher });
    expect(await (await web.get("https://a.example/x", signal)).text()).toBe("mine");
    expect(fetcher).toHaveBeenCalledWith("https://a.example/x", { signal });
    expect(asked).toEqual([]);
  });

  it("says whether the server or the proxy failed", async () => {
    fakeFetch(() => new Response("", { status: 404 }));
    await expect(new Web().get("https://a.example/", signal)).rejects.toThrow(
      "The server answered with status 404",
    );
    fakeFetch(() => Promise.reject(new TypeError("no")));
    await expect(new Web().get("https://a.example/", signal)).rejects.toThrow(/A proxy can help/);
    const web = new Web({ proxy: PROXY });
    await expect(web.get("https://a.example/", signal)).rejects.toThrow(/proxy cannot be reached/);
  });

  it("cannot have a proxy that is none, or a fetcher as well", () => {
    expect(() => new Web({ proxy: "https://p.example/" })).toThrow(/needs \{url\}/);
    expect(() => new Web({ proxy: PROXY, fetcher: vi.fn() })).toThrow(/not both/);
  });
});
