import type { Fetcher } from "@map-worker/toolkit";
import { importProjections, Web } from "@map-worker/toolkit/loading";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

const { signal } = new AbortController();
const PROXY = "https://p.example/?url={url}&k=1";
const LINK = "https://a.example/x?b=1&c=$&";
const ESCAPED = "https%3A%2F%2Fa.example%2Fx%3Fb%3D1%26c%3D%24%26";

type Answer = () => Response | Promise<Response>;

/** Answers every download of the browser, and keeps what was asked for. */
function fakeFetch(answer: Answer = () => new Response("ok")) {
  const fetched = vi.fn(async (_url: string | URL, _init: RequestInit) => answer());
  vi.stubGlobal("fetch", fetched);
  return { fetched, asked: () => fetched.mock.calls.map(([url]) => `${url}`) };
}

const failure = async (web: Web, link = LINK): Promise<string> =>
  web.get(link, signal).then(
    () => "",
    (error: unknown) => (error instanceof Error ? error.message : ""),
  );

const failing: Answer = async () => Promise.reject(new TypeError("no"));

const notFound = async () => new Response(null, { status: 404 });
const noLogin = async () => Promise.reject(new Error("no login"));
const throwing = () => {
  throw new Error("at once");
};

const moduleOf = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

afterEach(() => vi.unstubAllGlobals());

describe("Web", () => {
  it("loads from other websites through the proxy, with the whole link escaped", async () => {
    const { asked } = fakeFetch();
    await new Web({ proxy: PROXY }).get(LINK, signal);
    await new Web({ proxy: "/proxy?url={url}" }).get(LINK, signal);
    expect(asked()).toEqual([
      `https://p.example/?url=${ESCAPED}&k=1`,
      `http://localhost/proxy?url=${ESCAPED}`,
    ]);
  });

  it("loads from its own website without the proxy, by the complete address", async () => {
    const { asked } = fakeFetch();
    const web = new Web({ proxy: PROXY });
    await web.get("/own.kml", signal);
    await web.get("data:text/plain,x", signal);
    expect(asked()).toEqual(["http://localhost/own.kml", "data:text/plain,x"]);
  });

  it("loads all from the web with a fetcher, also from its own website", async () => {
    const { asked } = fakeFetch();
    const fetcher = vi.fn<Fetcher>(async () => new Response("mine"));
    const web = new Web({ fetcher });
    expect(await (await web.get(LINK, signal)).text()).toBe("mine");
    await web.get("/own.kml", signal);
    expect(fetcher.mock.calls).toEqual([
      [LINK, { signal, cache: "default" }],
      ["http://localhost/own.kml", { signal, cache: "default" }],
    ]);
    // The page has these already.
    await web.get("data:text/plain,x", signal);
    expect(asked()).toEqual(["data:text/plain,x"]);
  });

  it("can get another proxy later, or none", async () => {
    const { asked } = fakeFetch();
    const web = new Web({ proxy: PROXY });
    web.setProxy(undefined);
    await web.get(LINK, signal);
    web.setProxy("/p/{url}");
    await web.get(LINK, signal);
    expect(asked()).toEqual([LINK, `http://localhost/p/${ESCAPED}`]);
  });

  it("loads from a safe address on a safe page", async () => {
    vi.stubGlobal("location", { href: "https://maps.example/worker.js" });
    vi.resetModules();
    const { Web: SafeWeb } = await import("@map-worker/toolkit/loading");
    const { asked } = fakeFetch();
    await new SafeWeb().get("http://a.example/x", signal);
    // A proxy can load the other one as well.
    await new SafeWeb({ proxy: PROXY }).get("http://a.example/x", signal);
    expect(asked()).toEqual([
      "https://a.example/x",
      "https://p.example/?url=http%3A%2F%2Fa.example%2Fx&k=1",
    ]);
  });

  it("asks for a part of a file, and for what is new, also with a fetcher", async () => {
    const { fetched } = fakeFetch();
    const fetcher = vi.fn<Fetcher>(async () => new Response("mine"));
    const init = { signal, headers: { Range: "bytes=10-14" } };
    const caches = [
      [{}, "default"],
      [{ isAgain: true }, "no-cache"],
      // Chromium would only ask for one part at a time.
      [{ isPart: true, isAgain: true }, "no-store"],
    ] as const;
    for (const [more, cache] of caches) {
      const wanted = { range: [10, 5], ...more } as const;
      await new Web().get(LINK, signal, wanted);
      expect(fetched).toHaveBeenLastCalledWith(new URL(LINK), { ...init, cache });
      await new Web({ fetcher }).get(LINK, signal, wanted);
      expect(fetcher).toHaveBeenLastCalledWith(LINK, { ...init, cache });
    }
  });

  it("says who failed, and why", async () => {
    fakeFetch(() => new Response("", { status: 503 }));
    expect(await failure(new Web())).toBe("The server answered with status 503");
    expect(await failure(new Web({ proxy: PROXY }))).toBe("The proxy answered with status 503");
    expect(await failure(new Web({ fetcher: notFound }))).toBe(
      "The fetcher answered with status 404",
    );
    fakeFetch(failing);
    expect(await failure(new Web())).toBe(
      "The server cannot be reached, or does not allow it from this page. A proxy can help",
    );
    expect(await failure(new Web({ proxy: PROXY }))).toBe(
      "The proxy cannot be reached, or does not allow it from this page",
    );
    expect(await failure(new Web(), "https://")).toBe('"https://" is not an address');
  });

  it("says what is wrong with a fetcher, which is not ours", async () => {
    expect(await failure(new Web({ fetcher: noLogin }))).toBe("The fetcher failed: no login");
    expect(await failure(new Web({ fetcher: throwing }))).toBe("The fetcher failed: at once");
    const wrong = (async () => "text") as unknown as Fetcher;
    expect(await failure(new Web({ fetcher: wrong }))).toBe(
      "The fetcher failed: it gave no Response",
    );
  });

  it("fails with the reason of the signal when it is stopped", async () => {
    fakeFetch(failing);
    const stopped = AbortSignal.abort(new Error("moved on"));
    await expect(new Web().get(LINK, stopped)).rejects.toThrow("moved on");
  });

  it("gives an answer with any status to who asks for that", async () => {
    fakeFetch(() => new Response(null, { status: 416 }));
    expect((await new Web().ask(LINK, signal)).status).toBe(416);
  });

  it("gives all bytes, and fails when there are none", async () => {
    fakeFetch();
    expect(new TextDecoder().decode(await new Web().bytes(LINK, signal))).toBe("ok");
    fakeFetch(() => new Response(null, { status: 204 }));
    await expect(new Web({ proxy: PROXY }).bytes(LINK, signal)).rejects.toThrow(
      "The proxy answered with nothing",
    );
  });

  it.each([
    [{ proxy: "https://p.example/" }, /needs \{url\}/],
    [{ proxy: "" }, /needs \{url\}/],
    [{ proxy: "javascript:alert({url})" }, /not an address of the web/],
    [{ proxy: "http://{url}:x" }, /not an address of the web/],
    [{ proxy: PROXY, fetcher: async () => new Response() }, /not both/],
  ])("refuses %o", (options, message) => {
    expect(() => new Web(options)).toThrow(message);
  });

  it("refuses a proxy later when there is a fetcher", () => {
    const web = new Web({ fetcher: async () => new Response() });
    expect(() => web.setProxy(PROXY)).toThrow(/not both/);
    expect(() => web.setProxy(undefined)).not.toThrow();
  });
});

describe("Web.open", () => {
  it("imports the fetcher of the application", async () => {
    const fetcher = moduleOf("export default async (url) => new Response(url)");
    const web = await Web.open({ fetcher });
    expect(await (await web.get(LINK, signal)).text()).toBe(LINK);
  });

  it("refuses a module without a function, and both", async () => {
    const wrong = moduleOf("export default 5");
    await expect(Web.open({ fetcher: wrong })).rejects.toThrow(/fetcher ".+" is not a function/);
    await expect(Web.open({ proxy: PROXY, fetcher: wrong })).rejects.toThrow(/not both/);
  });
});

describe("importProjections", () => {
  it("imports the projections of the application", async () => {
    const url = moduleOf("export default (definition) => ({ definition })");
    expect((await importProjections(url))("EPSG:5041")).toEqual({ definition: "EPSG:5041" });
  });

  it("refuses a module without a function", async () => {
    const wrong = moduleOf("export const projections = () => undefined");
    await expect(importProjections(wrong)).rejects.toThrow(/projections ".+" is not a function/);
  });
});

describe("Fetcher", () => {
  it("can be fetch itself", () => {
    expectTypeOf<typeof fetch>().toExtend<Fetcher>();
  });
});
