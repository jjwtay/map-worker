import type { DrawOptions } from "../../types.js";

type Defaults = "pixelRatio" | "transparent" | "bgcolor" | "flipY" | "labels" | "cache";

/** What to draw, with the defaults filled in, so that requests for the same image are the same. */
export type DrawRequest = DrawOptions & Required<Pick<DrawOptions, Defaults>>;

/** @param hasCache - Whether the worker has a cache, which is used unless the options say no. */
export function drawRequest(options: DrawOptions, hasCache: boolean): DrawRequest {
  const { bgcolor } = options;
  return {
    ...options,
    pixelRatio: options.pixelRatio ?? 1,
    transparent: options.transparent ?? bgcolor === undefined,
    bgcolor: bgcolor ?? "#ffffff",
    flipY: options.flipY ?? false,
    labels: options.labels ?? true,
    cache: options.cache ?? hasCache,
  };
}
