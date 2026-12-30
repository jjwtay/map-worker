/** Checks a map before it is sent, as `@wms-ts/request` does for a URL. */
import {
  checkDrawOptions,
  checkInfoOptions,
  type DrawOptions,
  type InfoJob,
  MapWorkerError,
} from "@map-worker/core/protocol";

import type { GetFeatureInfoOptions, GetMapOptions } from "../types.js";
import { check, cssColor } from "./check.js";

/** The request for the server: checked, and without what cannot be sent. */
export function mapRequest(options: GetMapOptions): DrawOptions {
  const { signal: _signal, timeoutMs: _timeoutMs, bgcolor, ...rest } = options;
  checkDrawOptions(rest);
  const { bbox, width, height } = rest;
  const [west, south, east, north] = bbox;
  check(
    bbox.every(Number.isFinite) && west < east && south < north,
    `bbox has to be [west, south, east, north] with west < east and south < north, got [${bbox.join(", ")}]`,
  );
  for (const [name, value] of Object.entries({ width, height })) {
    check(
      Number.isInteger(value) && value > 0,
      `${name} has to be a whole number from 1, got ${value}`,
    );
  }
  return { ...rest, ...(bgcolor !== undefined && { bgcolor: cssColor("bgcolor", bgcolor) }) };
}

/** The request for what is at a pixel, checked like that for the map. */
export function infoJob(options: GetFeatureInfoOptions): InfoJob {
  const { queryLayers, infoFormat, featureCount = 1, ...map } = options;
  const request = mapRequest(map);
  const i = Math.floor(options.i);
  const j = Math.floor(options.j);
  checkInfoOptions({ queryLayers, featureCount });
  if (!(i >= 0 && i < request.width && j >= 0 && j < request.height)) {
    const message = `The pixel ${i}, ${j} is not in a map of ${request.width}×${request.height}`;
    throw new MapWorkerError("InvalidPoint", message);
  }
  return {
    ...request,
    ...(queryLayers !== undefined && { queryLayers }),
    infoFormat,
    i,
    j,
    featureCount,
  };
}
