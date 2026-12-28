/** Everything that the worker downloads goes through here. */
import { proxyProblem, throughProxy } from "../proxy-address.js";

/** Loads a link in another way than the browser does, such as through a proxy with a login. */
export type Fetcher = (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;

/** Where the worker is from. A test in Node.js has no location. */
const HERE = (globalThis as { readonly location?: Location }).location?.href ?? "http://localhost/";

/** Whether the browser can load it without help. */
function isOwn(url: URL): boolean {
  return ["data:", "blob:"].includes(url.protocol) || url.origin === new URL(HERE).origin;
}

export class Web {
  readonly #fetcher: Fetcher | undefined;
  #proxy: string | undefined;

  constructor(proxy?: string, fetcher?: Fetcher) {
    this.#fetcher = fetcher;
    this.setProxy(proxy);
  }

  /** The address of a proxy, for all downloads from now on. An own fetcher goes before it. */
  setProxy(proxy: string | undefined): void {
    const problem = proxy === undefined ? undefined : proxyProblem(proxy, HERE);
    if (problem !== undefined) {
      throw new TypeError(`The address of the proxy cannot be used. ${problem}`);
    }
    this.#proxy = proxy;
  }

  /** Loads something, and fails with a message for people. */
  async get(link: string, signal: AbortSignal): Promise<Response> {
    const url = new URL(link, HERE);
    const [who, response] = this.#ask(url, signal);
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

  #ask(url: URL, signal: AbortSignal): readonly ["server" | "proxy", Promise<Response>] {
    if (!isOwn(url)) {
      if (this.#fetcher !== undefined) {
        // It is not ours, so it could also throw before there is a promise.
        const fetcher = this.#fetcher;
        return ["proxy", (async () => fetcher(url.href, { signal }))()];
      }
      if (this.#proxy !== undefined) {
        return ["proxy", fetch(throughProxy(this.#proxy, url.href, HERE), { signal })];
      }
    }
    if (HERE.startsWith("https:") && url.protocol === "http:") {
      // A safe page cannot load it as it is written, and most servers have both.
      url.protocol = "https:";
    }
    return ["server", fetch(url, { signal })];
  }
}
