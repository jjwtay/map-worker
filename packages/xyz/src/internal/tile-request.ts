import type { DrawOptions } from "@map-worker/core/protocol";
import { tileBox, type TileGrid } from "@wmts-ts/grid";

import type { GetTileOptions } from "../types.js";

/** The image to draw for a tile: checked, and without what cannot be sent. */
export function tileRequest(grid: TileGrid, options: GetTileOptions): DrawOptions {
  const {
    layer,
    layers = [layer ?? ""],
    style,
    styles,
    z,
    x,
    y,
    signal: _signal,
    timeoutMs: _timeoutMs,
    ...rest
  } = options;
  const { pixelRatio = 1, bgcolor } = rest;
  if (layers.length === 0) {
    throw new RangeError("layers has to have at least one item");
  }
  if (styles !== undefined && styles.length !== layers.length) {
    const message = `styles has to have an item for each of the ${layers.length} layers, got ${styles.length}`;
    throw new RangeError(message);
  }
  const level = String(z);
  const bbox = tileBox(grid, { level, column: x, row: y });
  if (!(Number.isFinite(pixelRatio) && pixelRatio > 0)) {
    throw new RangeError(`pixelRatio has to be more than 0, got ${pixelRatio}`);
  }
  if (bgcolor !== undefined && !/^#[0-9a-f]{6}$/i.test(bgcolor)) {
    throw new RangeError(`bgcolor has to be #RRGGBB, got "${bgcolor}"`);
  }
  // `tileBox` has found the level.
  const [width, height] = grid.levels.find(({ id }) => id === level)?.tileSize ?? [0, 0];
  const pixels = (size: number): number => Math.max(1, Math.round(size * pixelRatio));
  return {
    ...rest,
    layers,
    ...(style !== undefined && { styles: [style] }),
    ...(styles !== undefined && { styles }),
    crs: grid.crs,
    bbox,
    width: pixels(width),
    height: pixels(height),
  };
}
