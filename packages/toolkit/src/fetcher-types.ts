/** Shared public types of @map-worker/toolkit: how an application downloads for a plugin. */

/**
 * The default export of a module of yours that downloads files for a plugin, such as through a proxy
 * with a login. It runs in the worker, and gets complete addresses only.
 *
 * @param url - What to load.
 * @param init - What to give to `fetch`: a signal that stops it, headers when only a part of a file
 * is needed, and how to use the cache of the browser.
 *
 * @example
 * ```ts
 * import type { Fetcher } from "@map-worker/toolkit";
 *
 * const fetcher: Fetcher = async (url, init) =>
 *   fetch(`/proxy?url=${encodeURIComponent(url)}`, { ...init, credentials: "include" });
 * export default fetcher;
 * ```
 */
export type Fetcher = (
  url: string,
  init: {
    readonly signal: AbortSignal;
    readonly headers?: Readonly<Record<string, string>>;
    readonly cache: "default" | "no-cache" | "no-store";
  },
) => Promise<Response>;
