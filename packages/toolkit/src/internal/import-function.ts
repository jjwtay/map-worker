/** Loads the modules of an application, each of which has a function as its default export. */
import type { Fetcher } from "../fetcher-types.js";
import type { Projections } from "../projection-types.js";

async function importFunction(url: string, what: string): Promise<unknown> {
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const hasDefault = typeof module === "object" && module !== null && "default" in module;
  if (!hasDefault || typeof module.default !== "function") {
    throw new TypeError(`The default export of the ${what} "${url}" is not a function`);
  }
  return module.default;
}

/** The function of the module for downloads. */
export async function importFetcher(url: string): Promise<Fetcher> {
  return (await importFunction(url, "fetcher")) as Fetcher;
}

/**
 * Loads the module of an application that gives projections, for an option of a plugin.
 *
 * @param url - Its complete URL.
 * @returns Its default export, for `projectionFrom` of `@map-worker/toolkit/drawing`.
 * @throws TypeError when that is not a function.
 */
export async function importProjections(url: string): Promise<Projections> {
  return (await importFunction(url, "projections")) as Projections;
}
