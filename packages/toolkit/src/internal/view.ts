import type { RenderRequest } from "@map-worker/core/plugin";

import type { Projection } from "../projection-types.js";

/** What is drawn: the part of a request that says where and how large. */
export interface DrawingView extends Pick<
  RenderRequest,
  "crs" | "bbox" | "width" | "height" | "pixelRatio"
> {
  /** The projection of the CRS, when it is none of those that are built in. */
  readonly projection?: Projection | undefined;
}

/** How many units of the map a pixel of the page has. */
export function resolutionOf({ bbox, width, height, pixelRatio }: DrawingView): number {
  const [west, south, east, north] = bbox;
  return Math.max((east - west) / width, (north - south) / height) * pixelRatio;
}
