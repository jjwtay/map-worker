import type { DrawOptions } from "@map-worker/core/protocol";

import type { GetViewOptions, ViewCamera } from "../types.js";
import { SCREEN } from "./screen.js";

/** What the server gets. It sets `cache` itself. */
export type ViewRequest = Omit<DrawOptions, "cache">;

function assertPositive(name: string, value: number): void {
  if (!(Number.isFinite(value) && value > 0)) {
    throw new RangeError(`${name} has to be more than 0, got ${value}`);
  }
}

/** The image to draw for a camera: checked, and without what cannot be sent. */
export function viewRequest<Camera extends ViewCamera>(
  options: GetViewOptions<Camera>,
): ViewRequest {
  const {
    camera: { width, height },
    signal: _signal,
    timeoutMs: _timeoutMs,
    ...rest
  } = options;
  const { layers, styles, pixelRatio = 1, bgcolor } = rest;
  if (layers.length === 0) {
    throw new RangeError("layers has to have at least one item");
  }
  if (styles !== undefined && styles.length !== layers.length) {
    const message = `styles has to have an item for each of the ${layers.length} layers, got ${styles.length}`;
    throw new RangeError(message);
  }
  assertPositive("camera.width", width);
  assertPositive("camera.height", height);
  assertPositive("pixelRatio", pixelRatio);
  if (bgcolor !== undefined && !/^#[0-9a-f]{6}$/i.test(bgcolor)) {
    throw new RangeError(`bgcolor has to be #RRGGBB, got "${bgcolor}"`);
  }
  const pixels = (size: number): number => Math.max(1, Math.round(size * pixelRatio));
  return {
    ...rest,
    crs: SCREEN,
    bbox: [0, 0, width, height],
    width: pixels(width),
    height: pixels(height),
  };
}
