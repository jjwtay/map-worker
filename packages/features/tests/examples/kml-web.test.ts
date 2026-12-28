import { afterEach, describe, expect, it, vi } from "vitest";

import { isPublic } from "../../examples/kml/dev-proxy.ts";
import { proxyProblem, throughProxy } from "../../examples/kml/proxy-address.ts";
import { fileNameOf, originalOf } from "../../examples/kml/worker/save.ts";
import { Web } from "../../examples/kml/worker/web.ts";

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

  it("uses an own fetcher in place of all that", async () => {
    const asked = fakeFetch();
    const fetcher = vi.fn(async () => new Response("mine"));
    const web = new Web("https://p.example/?url={url}", fetcher);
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

  it("fails with a proxy that cannot be used", () => {
    expect(() => new Web("https://p.example/")).toThrow(/needs \{url\}/);
  });
});

describe("a file to be saved", () => {
  it.each([
    ["Census blocks of New York", false, "census-blocks-of-new-york.kml"],
    ["Google's KML samples", true, "googles-kml-samples.kmz"],
    ["Zürich.kml", true, "zurich.kmz"],
    ["東京", false, "東京.kml"],
    ["../..", false, "file.kml"],
  ])("has a name that Google Earth knows: %s", (name, isKmz, expected) => {
    expect(fileNameOf(name, isKmz)).toBe(expected);
  });

  it("is a KMZ when its content is one, and says how far it is", async () => {
    const content = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
    fakeFetch(() => new Response(content, { headers: { "Content-Length": "5" } }));
    const onProgress = vi.fn();
    const source = { name: "A b", from: "https://a.example/x" };
    const { name, file } = await originalOf(source, new Web(), onProgress, signal);
    expect(name).toBe("a-b.kmz");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(content);
    expect(onProgress).toHaveBeenLastCalledWith(5, 5);
  });
});

describe("the proxy for development", () => {
  it.each(["8.8.8.8", "185.199.108.133", "2606:50c0:8000::153"])("may ask %s", (address) =>
    expect(isPublic(address)).toBe(true),
  );
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fd00::1",
    "2002:7f00:1::",
    "localhost",
  ])("may not ask %s", (address) => expect(isPublic(address)).toBe(false));
});
