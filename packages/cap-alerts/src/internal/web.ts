/** Downloads, through a proxy or a function of the application. */
import type { CapAlertsFetcher } from "../types.js";

const PLACE = "{url}";

/** Where the worker is from. A test in Node.js has no location. */
const HERE = (globalThis as { readonly location?: Location }).location?.href ?? "http://localhost/";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The function of an application's own module. */
export async function importFetcher(url: string): Promise<CapAlertsFetcher> {
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const fetcher =
    typeof module === "object" && module !== null && "default" in module
      ? module.default
      : undefined;
  if (typeof fetcher !== "function") {
    throw new TypeError(`The default export of the fetcher "${url}" is not a function`);
  }
  return async (link, init) => {
    const response: unknown = await fetcher(link, init);
    if (!(response instanceof Response)) {
      throw new TypeError("it gave no Response");
    }
    return response;
  };
}

function checkProxy(proxy: string): void {
  if (!proxy.includes(PLACE)) {
    throw new TypeError(
      `The address of the proxy needs ${PLACE} where the link goes, such as https://example.com/proxy?url=${PLACE}`,
    );
  }
  const url = URL.parse(proxy, HERE);
  if (url === null || !/^https?:$/.test(url.protocol)) {
    throw new TypeError("The address of the proxy is not an address of the web");
  }
}

/** How to download. With neither, the browser loads the link itself. */
export interface DownloadOptions {
  readonly proxy?: string | undefined;
  readonly fetcher?: CapAlertsFetcher | undefined;
}

/** Loads a link, and fails with a message for people. */
export type Download = (link: string, signal: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>;

/**
 * Makes the function that downloads.
 *
 * @throws TypeError when the options cannot be used.
 */
export function downloader({ proxy, fetcher }: DownloadOptions): Download {
  if (proxy !== undefined && fetcher !== undefined) {
    throw new TypeError("There can be a proxy or a fetcher, but not both");
  }
  if (proxy !== undefined) {
    checkProxy(proxy);
  }
  const who = fetcher !== undefined ? "fetcher" : proxy !== undefined ? "proxy" : "server";

  const ask = async (link: string, signal: AbortSignal): Promise<Response> => {
    if (fetcher !== undefined) {
      return fetcher(link, { signal });
    }
    const address = proxy?.replaceAll(PLACE, () => encodeURIComponent(link)) ?? link;
    return fetch(new URL(address, HERE).href, { signal });
  };

  const whyNot = (error: unknown): string => {
    switch (who) {
      case "fetcher":
        return `The fetcher failed: ${messageOf(error)}`;
      case "proxy":
        return "The proxy cannot be reached, or does not allow it from this page";
      case "server":
        return "The server cannot be reached, or does not allow it from this page, which then needs a proxy or a fetcher";
    }
  };

  return async (link, signal) => {
    const response = await ask(link, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      throw new Error(whyNot(error), { cause: error });
    });
    if (!response.ok) {
      throw new Error(`The ${who} answered with status ${response.status}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) {
      throw new Error(`The ${who} answered with nothing`);
    }
    return bytes;
  };
}
