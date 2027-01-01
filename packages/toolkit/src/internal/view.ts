import type { RenderRequest } from "@map-worker/core/plugin";

import type { Projection } from "../projection-types.js";

/** One of the copies of the world that an image shows. */
export interface World {
  /**
   * Whether this is the first copy that has something, which then draws it on both sides of 180 degrees.
   * The answer stays the same for the same copy.
   *
   * @param what - What it is.
   */
  readonly isFirst: (what: string) => boolean;
}

/** What is drawn: the part of a request that says where and how large. */
export interface DrawingView extends Pick<
  RenderRequest,
  "crs" | "bbox" | "width" | "height" | "pixelRatio" | "labels"
> {
  /** The projection of the CRS, when it is none of those that are built in. */
  readonly projection?: Projection | undefined;
  /** Which copy of the world it is, when there are several. `worldsOf` gives it. */
  readonly world?: World | undefined;
}

/** How many units of the map a pixel of the page has. */
export function resolutionOf({ bbox, width, height, pixelRatio }: DrawingView): number {
  const [west, south, east, north] = bbox;
  return Math.max((east - west) / width, (north - south) / height) * pixelRatio;
}
