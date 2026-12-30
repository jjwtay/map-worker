/** Everything that a plugin downloads goes through here. */
import type { Fetcher } from "../fetcher-types.js";
import type { Wanted, WebOptions } from "../loading-types.js";
import { importFetcher } from "./import-function.js";
import { proxyProblem, throughProxy } from "./proxy-address.js";

type Who = "server" | "proxy" | "fetcher";

const BOTH = "There can be a proxy or a fetcher, but not both";

/** Where the worker is from. A test in Node.js has no location. */
const HERE = (globalThis as { readonly location?: Location }).location?.href ?? "http://localhost/";

/** A safe page cannot load it from an unsafe address, and most servers have both. */
function safe(url: URL): URL {
  if (HERE.startsWith("https:") && url.protocol === "http:") {
    url.protocol = "https:";
  }
  return url;
}

function initOf(signal: AbortSignal, { range, isPart, isAgain }: Wanted): Parameters<Fetcher>[1] {
  return {
    signal,
    ...(range !== undefined && {
      headers: { Range: `bytes=${range[0]}-${range[0] + range[1] - 1}` },
    }),
    cache: isPart === true ? "no-store" : isAgain === true ? "no-cache" : "default",
  };
}

/** Why there is no answer, for people. */
function whyNot(who: Who, error: unknown): string {
  switch (who) {
    case "fetcher":
      return `The fetcher failed: ${error instanceof Error ? error.message : String(error)}`;
    case "proxy":
      return "The proxy cannot be reached, or does not allow it from this page";
    case "server":
      return "The server cannot be reached, or does not allow it from this page. A proxy can help";
  }
}

/**
 * Downloads files, also from websites that do not allow it from the page (CORS): through a proxy, or
 * with a function of the application. Its errors have messages for people.
 *
 * A link can be relative to the worker. The proxy is not used for the website of the page itself. A
 * fetcher is, and gets all links but those that begin with `data:` or `blob:`.
 *
 * @example
 * ```ts
 * const web = await Web.open({ proxy: "/proxy?url={url}" });
 * const response = await web.get("https://example.com/parcels.kml", signal);
 * ```
 */
export class Web {
  readonly #fetcher: Fetcher | undefined;
  #proxy: string | undefined;

  /** @throws TypeError when the proxy cannot be used, or when there is a fetcher as well. */
  constructor({ proxy, fetcher }: WebOptions = {}) {
    this.#fetcher = fetcher;
    this.setProxy(proxy);
  }

  /**
   * Makes one from the options of a plugin.
   *
   * @param options - The proxy, or the complete URL of a module whose default export is a `Fetcher`.
   * @throws TypeError when the options cannot be used.
   */
  static async open({
    proxy,
    fetcher,
  }: {
    readonly proxy?: string | undefined;
    readonly fetcher?: string | undefined;
  }): Promise<Web> {
    if (proxy !== undefined && fetcher !== undefined) {
      throw new TypeError(BOTH);
    }
    return new Web({
      proxy,
      fetcher: fetcher === undefined ? undefined : await importFetcher(fetcher),
    });
  }

  /**
   * Uses another proxy from now on, or none.
   *
   * @throws TypeError when the proxy cannot be used, or when there is a fetcher.
   */
  setProxy(proxy: string | undefined): void {
    if (proxy !== undefined && this.#fetcher !== undefined) {
      throw new TypeError(BOTH);
    }
    const problem = proxy === undefined ? undefined : proxyProblem(proxy, HERE);
    if (problem !== undefined) {
      throw new TypeError(`The address of the proxy cannot be used. ${problem}`);
    }
    this.#proxy = proxy;
  }

  /** Gives the answer to a request, whatever its status is. */
  async ask(link: string, signal: AbortSignal, wanted: Wanted = {}): Promise<Response> {
    const [, response] = await this.#answerTo(link, signal, wanted);
    return response;
  }

  /** Loads something. It is an error when the status says that it is not there. */
  async get(link: string, signal: AbortSignal, wanted: Wanted = {}): Promise<Response> {
    const [who, response] = await this.#answerTo(link, signal, wanted);
    if (!response.ok) {
      throw new Error(`The ${who} answered with status ${response.status}`);
    }
    return response;
  }

  /** Loads all bytes of something. It is an error when there are none. */
  async bytes(link: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    const response = await this.get(link, signal);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) {
      throw new Error(`The ${this.#whoLoads(new URL(link, HERE))} answered with nothing`);
    }
    return bytes;
  }

  #whoLoads(url: URL): Who {
    if (["data:", "blob:"].includes(url.protocol)) {
      return "server";
    }
    if (this.#fetcher !== undefined) {
      return "fetcher";
    }
    return this.#proxy === undefined || url.origin === new URL(HERE).origin ? "server" : "proxy";
  }

  async #answerTo(
    link: string,
    signal: AbortSignal,
    wanted: Wanted,
  ): Promise<readonly [who: Who, response: Response]> {
    if (!URL.canParse(link, HERE)) {
      throw new Error(`"${link}" is not an address`);
    }
    const url = new URL(link, HERE);
    const who = this.#whoLoads(url);
    try {
      return [who, await this.#load(who, url, initOf(signal, wanted))];
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(whyNot(who, error), { cause: error });
    }
  }

  async #load(who: Who, url: URL, init: Parameters<Fetcher>[1]): Promise<Response> {
    if (who === "server") {
      return fetch(safe(url), init);
    }
    if (this.#fetcher === undefined) {
      return fetch(throughProxy(this.#proxy ?? "", url.href, HERE), init);
    }
    const response: unknown = await this.#fetcher(url.href, init);
    if (!(response instanceof Response)) {
      throw new TypeError("it gave no Response");
    }
    return response;
  }
}
