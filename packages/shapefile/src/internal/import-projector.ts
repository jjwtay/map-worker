import type { ShapefileProjector } from "../types.js";

/** The function of a module of the application, when there is one. */
export async function importProjector(
  url: string | undefined,
): Promise<ShapefileProjector | undefined> {
  if (url === undefined) {
    return undefined;
  }
  const module: unknown = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const hasDefault = typeof module === "object" && module !== null && "default" in module;
  if (!hasDefault || typeof module.default !== "function") {
    throw new TypeError(`The default export of the projector "${url}" is not a function`);
  }
  return module.default as ShapefileProjector;
}
