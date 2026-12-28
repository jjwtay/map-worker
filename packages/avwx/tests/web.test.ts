import { afterEach, describe, expect, it, vi } from "vitest";

import { downloader } from "../src/internal/web.ts";

const { signal } = new AbortController();
const LINK = "https://aviationweather.gov/a?b=1&c=2";

function fakeFetch(answer: () => Response | Promise<Response> = () => new Response("ok")) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(String(url));
    return answer();
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

const noLogin = async (): Promise<Response> => Promise.reject(new Error("no login"));

const failure = async (get: ReturnType<typeof downloader>): Promise<string> =>
  get(LINK, signal).then(
    () => "",
    (error: unknown) => (error instanceof Error ? error.message : ""),
  );

describe("downloader", () => {
  it("loads through a proxy, with the whole link escaped", async () => {
    const asked = fakeFetch();
    const get = downloader({ proxy: "https://p.example/?url={url}&k=1" });
    expect(new TextDecoder().decode(await get(LINK, signal))).toBe("ok");
    await downloader({ proxy: "/proxy?url={url}" })(LINK, signal);
    const escaped = "https%3A%2F%2Faviationweather.gov%2Fa%3Fb%3D1%26c%3D2";
    expect(asked).toEqual([
      `https://p.example/?url=${escaped}&k=1`,
      `http://localhost/proxy?url=${escaped}`,
    ]);
  });

  it("loads with a function in place of it", async () => {
    const asked = fakeFetch();
    const fetcher = vi.fn(async () => new Response("mine"));
    expect(new TextDecoder().decode(await downloader({ fetcher })(LINK, signal))).toBe("mine");
    expect(fetcher).toHaveBeenCalledWith(LINK, { signal });
    expect(asked).toEqual([]);
  });

  it("says what went wrong", async () => {
    fakeFetch(() => new Response("", { status: 503 }));
    expect(await failure(downloader({}))).toBe("The server answered with status 503");
    fakeFetch(() => new Response(null, { status: 204 }));
    expect(await failure(downloader({}))).toMatch(/answered with nothing/);
    fakeFetch(() => Promise.reject(new TypeError("no")));
    expect(await failure(downloader({}))).toMatch(/needs a proxy or a fetcher/);
    expect(await failure(downloader({ proxy: "/p?{url}" }))).toMatch(/proxy cannot be reached/);
    expect(await failure(downloader({ fetcher: noLogin }))).toBe("The fetcher failed: no login");
  });

  it.each([
    [{ proxy: "https://p.example/" }, /needs \{url\}/],
    [{ proxy: "javascript:{url}" }, /not an address of the web/],
    [{ proxy: "/p?{url}", fetcher: async () => new Response() }, /not both/],
  ])("refuses %o", (options, message) => {
    expect(() => downloader(options)).toThrow(message);
  });
});
