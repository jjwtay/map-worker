import { afterEach, describe, expect, it, vi } from "vitest";

import { Web } from "../src/internal/web.ts";

const { signal } = new AbortController();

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
    const web = new Web({ proxy: "https://p.example/?url={url}" });
    await web.get("https://a.example/x.shp?b=1&c=2", signal);
    await web.get("/own.shp", signal);
    expect(asked).toEqual([
      "https://p.example/?url=https%3A%2F%2Fa.example%2Fx.shp%3Fb%3D1%26c%3D2",
      "http://localhost/own.shp",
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

  it("says whether the server or the proxy cannot be reached", async () => {
    fakeFetch(() => Promise.reject(new TypeError("no")));
    await expect(new Web().get("https://a.example/", signal)).rejects.toThrow(/A proxy can help/);
    const web = new Web({ proxy: "https://p.example/?url={url}" });
    await expect(web.get("https://a.example/", signal)).rejects.toThrow(/proxy cannot be reached/);
  });

  it("fails with a proxy that cannot be used, or with both", () => {
    expect(() => new Web({ proxy: "https://p.example/" })).toThrow(/needs \{url\}/);
    expect(() => new Web({ proxy: "javascript:alert({url})" })).toThrow(/not an address/);
    expect(() => new Web({ proxy: "/p?url={url}", fetcher: fetch })).toThrow(/not both/);
  });
});
