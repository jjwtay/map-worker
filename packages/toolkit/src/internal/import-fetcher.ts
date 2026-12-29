import type { Fetcher } from "../fetcher-types.js";

/** The function of a module of the application. */
export async function importFetcher(url: string): Promise<Fetcher> {
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const hasDefault = typeof module === "object" && module !== null && "default" in module;
  if (!hasDefault || typeof module.default !== "function") {
    throw new TypeError(`The default export of the fetcher "${url}" is not a function`);
  }
  return module.default as Fetcher;
}
