/** Imports the modules of an application. */
import type { ShapefileFetcher, ShapefileProjector } from "../types.js";

/** The functions that an application can have, by what they are called in messages. */
interface Functions {
  readonly fetcher: ShapefileFetcher;
  readonly projector: ShapefileProjector;
}

/** The default export of a module, when there is one. */
export async function importFunction<K extends keyof Functions>(
  what: K,
  url: string | undefined,
): Promise<Functions[K] | undefined> {
  if (url === undefined) {
    return undefined;
  }
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const hasDefault = typeof module === "object" && module !== null && "default" in module;
  if (!hasDefault || typeof module.default !== "function") {
    throw new TypeError(`The default export of the ${what} "${url}" is not a function`);
  }
  return module.default as Functions[K];
}
