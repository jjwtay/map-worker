/** Checks a map before it is sent, as `@wms-ts/request` does for a URL. */
import { type DrawOptions, type InfoJob, MapWorkerError } from "@map-worker/core/protocol";

import type { GetFeatureInfoOptions, GetMapOptions } from "../types.js";

function check(valid: boolean, message: string): void {
  if (!valid) {
    throw new RangeError(message);
  }
}

/** `color` as CSS has it: `#RRGGBB`. */
function cssColor(color: string): string {
  const digits = /^(?:#|0x)([0-9a-f]{6})$/i.exec(color)?.[1];
  if (digits === undefined) {
    throw new RangeError(`bgcolor has to be #RRGGBB or 0xRRGGBB, got "${color}"`);
  }
  return `#${digits}`;
}

/** The request for the server: checked, and without what cannot be sent. */
export function mapRequest(options: GetMapOptions): DrawOptions {
  const { signal: _signal, timeoutMs: _timeoutMs, bgcolor, ...rest } = options;
  const { layers, styles, bbox, width, height, pixelRatio = 1 } = rest;
  const [west, south, east, north] = bbox;
  check(layers.length > 0, "layers has to have at least one item");
  check(
    styles === undefined || styles.length === layers.length,
    `styles has to have an item for each of the ${layers.length} layers, got ${styles?.length}`,
  );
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
  check(
    Number.isFinite(pixelRatio) && pixelRatio > 0,
    `pixelRatio has to be more than 0, got ${pixelRatio}`,
  );
  return { ...rest, ...(bgcolor !== undefined && { bgcolor: cssColor(bgcolor) }) };
}

/** The request for what is at a pixel, checked like that for the map. */
export function infoJob(options: GetFeatureInfoOptions): InfoJob {
  const { queryLayers, infoFormat, featureCount = 1, ...map } = options;
  const request = mapRequest(map);
  const i = Math.floor(options.i);
  const j = Math.floor(options.j);
  check(queryLayers?.length !== 0, "queryLayers has to have at least one item");
  check(
    Number.isInteger(featureCount) && featureCount > 0,
    `featureCount has to be a whole number from 1, got ${featureCount}`,
  );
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
