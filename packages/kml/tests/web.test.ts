import { afterEach, describe, expect, it, vi } from "vitest";

import { proxyProblem, throughProxy } from "../src/internal/proxy-address.ts";
import { Web } from "../src/internal/web.ts";

const BASE = "https://maps.example/demo/";
const { signal } = new AbortController();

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

describe("the address of a proxy", () => {
  it.each(["https://p.example/?url={url}", "/proxy?url={url}", "http://p.example/{url}"])(
    "can be %s",
    (address) => expect(proxyProblem(address, BASE)).toBeUndefined(),
  );

  it.each([
    ["https://p.example/", /needs \{url\}/],
    ["", /needs \{url\}/],
    ["javascript:alert({url})", /not an address of the web/],
    ["http://{url}:x", /not an address of the web/],
  ])("cannot be %s", (address, problem) => expect(proxyProblem(address, BASE)).toMatch(problem));

  it("has the whole link in it, escaped", () => {
    expect(throughProxy("/p?url={url}&a=1", "https://a.example/x?b=1&c=$&", BASE)).toBe(
      "https://maps.example/p?url=https%3A%2F%2Fa.example%2Fx%3Fb%3D1%26c%3D%24%26&a=1",
    );
  });
});

describe("Web", () => {
  it("loads from other sites through the proxy, and from its own directly", async () => {
    const asked = fakeFetch();
    const web = new Web("https://p.example/?url={url}");
    await web.get("https://a.example/x", signal);
    await web.get("/own.kml", signal);
    web.setProxy(undefined);
    await web.get("https://a.example/x", signal);
    expect(asked).toEqual([
      "https://p.example/?url=https%3A%2F%2Fa.example%2Fx",
      "http://localhost/own.kml",
      "https://a.example/x",
    ]);
  });

  it("uses an own fetcher for other sites", async () => {
    const asked = fakeFetch();
    const fetcher = vi.fn(async () => new Response("mine"));
    const web = new Web(undefined, fetcher);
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
    const web = new Web("https://p.example/?url={url}");
    await expect(web.get("https://a.example/", signal)).rejects.toThrow(/proxy cannot be reached/);
  });

  it("cannot have a proxy and a fetcher", () => {
    const web = new Web(undefined, async () => new Response());
    expect(() => web.setProxy("https://p.example/?url={url}")).toThrow(/not both/);
  });

  it("fails with a proxy that cannot be used", () => {
    expect(() => new Web("https://p.example/")).toThrow(/needs \{url\}/);
  });
});
