/** Everything that the worker downloads goes through here. */
import { proxyProblem, throughProxy } from "./proxy-address.js";
import type { KmlFetcher } from "../types.js";

export const BOTH = "There can be a proxy or a fetcher, but not both";

/** The function of an application's own module. */
export async function importFetcher(url: string): Promise<KmlFetcher> {
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const fetcher = typeof module === "object" && module !== null && "default" in module;
  if (!fetcher || typeof module.default !== "function") {
    throw new TypeError(`The default export of the fetcher "${url}" is not a function`);
  }
  return module.default as KmlFetcher;
}

/** Where the worker is from. A test in Node.js has no location. */
const HERE = (globalThis as { readonly location?: Location }).location?.href ?? "http://localhost/";

/** Whether the browser can load it without help. */
function isOwn(url: URL): boolean {
  return ["data:", "blob:"].includes(url.protocol) || url.origin === new URL(HERE).origin;
}

export class Web {
  readonly #fetcher: KmlFetcher | undefined;
  #proxy: string | undefined;

  constructor(proxy?: string, fetcher?: KmlFetcher) {
    this.#fetcher = fetcher;
    this.setProxy(proxy);
  }

  /** The address of a proxy, for all downloads from now on. */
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

  /**
   * Loads something, and fails with a message for people.
   *
   * @param isAgain - Whether to ask the server if there is something newer than in the cache.
   */
  async get(link: string, signal: AbortSignal, isAgain = false): Promise<Response> {
    const url = new URL(link, HERE);
    const [who, response] = this.#ask(url, { signal, ...(isAgain && { cache: "no-cache" }) });
    const answer = await response.catch((error: unknown) => {
      signal.throwIfAborted();
      const why =
        who === "server"
          ? "The server may not allow it from this page. A proxy can help."
          : "The proxy cannot be reached, or does not allow it from this page.";
      throw new Error(`The download failed. ${why}`, { cause: error });
    });
    if (!answer.ok) {
      throw new Error(`The ${who} answered with status ${answer.status}`);
    }
    return answer;
  }

  #ask(
    url: URL,
    init: RequestInit & { readonly signal: AbortSignal },
  ): readonly ["server" | "proxy", Promise<Response>] {
    if (!isOwn(url)) {
      if (this.#fetcher !== undefined) {
        // It is not ours, so it could also throw before there is a promise.
        const fetcher = this.#fetcher;
        return ["proxy", (async () => fetcher(url.href, { signal: init.signal }))()];
      }
      if (this.#proxy !== undefined) {
        return ["proxy", fetch(throughProxy(this.#proxy, url.href, HERE), init)];
      }
    }
    if (HERE.startsWith("https:") && url.protocol === "http:") {
      // A safe page cannot load it as it is written, and most servers have both.
      url.protocol = "https:";
    }
    return ["server", fetch(url, init)];
  }
}
