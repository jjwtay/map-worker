/** Everything that the worker downloads goes through here. */
import type { AixmFetcher } from "../types.js";
import { proxyProblem, throughProxy } from "./proxy-address.js";

/** The function of an application's own module. */
export async function importFetcher(url: string): Promise<AixmFetcher> {
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const hasDefault = typeof module === "object" && module !== null && "default" in module;
  if (!hasDefault || typeof module.default !== "function") {
    throw new TypeError(`The default export of the fetcher "${url}" is not a function`);
  }
  return module.default as AixmFetcher;
}

/** Where the worker is from. A test in Node.js has no location. */
const HERE = (globalThis as { readonly location?: Location }).location?.href ?? "http://localhost/";

/** Whether the browser can load it without help. */
function isOwn(url: URL): boolean {
  return ["data:", "blob:"].includes(url.protocol) || url.origin === new URL(HERE).origin;
}

/** A safe page cannot load it from an unsafe address, and most servers have both. */
function safe(url: URL): URL {
  if (HERE.startsWith("https:") && url.protocol === "http:") {
    url.protocol = "https:";
  }
  return url;
}

/** How to load from other sites. There can be one of both. */
export interface WebOptions {
  readonly proxy?: string | undefined;
  readonly fetcher?: AixmFetcher | undefined;
}

export class Web {
  readonly #fetcher: AixmFetcher | undefined;
  readonly #proxy: string | undefined;

  constructor({ proxy, fetcher }: WebOptions = {}) {
    if (proxy !== undefined && fetcher !== undefined) {
      throw new TypeError("There can be a proxy or a fetcher, but not both");
    }
    const problem = proxy === undefined ? undefined : proxyProblem(proxy, HERE);
    if (problem !== undefined) {
      throw new TypeError(`The address of the proxy cannot be used. ${problem}`);
    }
    this.#proxy = proxy;
    this.#fetcher = fetcher;
  }

  /** Loads something, and fails with a message for people. */
  async get(link: string, signal: AbortSignal): Promise<Response> {
    const url = new URL(link, HERE);
    const isDirect = isOwn(url) || (this.#fetcher === undefined && this.#proxy === undefined);
    const answer = await this.#ask(url, isDirect, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      const why = isDirect
        ? "The server may not allow it from this page. A proxy can help."
        : "The proxy cannot be reached, or does not allow it from this page.";
      throw new Error(`The download failed. ${why}`, { cause: error });
    });
    if (!answer.ok) {
      const who = isDirect ? "server" : "proxy";
      throw new Error(`The ${who} answered with status ${answer.status}`);
    }
    return answer;
  }

  async #ask(url: URL, isDirect: boolean, signal: AbortSignal): Promise<Response> {
    if (isDirect) {
      return fetch(safe(url), { signal });
    }
    return this.#fetcher === undefined
      ? fetch(throughProxy(this.#proxy ?? "", url.href, HERE), { signal })
      : this.#fetcher(url.href, { signal });
  }
}
