import type { DrawOptions } from "@map-worker/core/protocol";
import { findTile, type Tile, tileBox, type TileGrid, tilesAround } from "@wmts-ts/grid";

import type { GetTileOptions } from "../types.js";
import type { Around } from "./messages.js";

/** The image to draw for a tile: checked, and without what cannot be sent. */
export function tileRequest(grid: TileGrid, options: GetTileOptions): DrawOptions {
  const {
    layer,
    layers = [layer ?? ""],
    style,
    styles,
    z: _z,
    x: _x,
    y: _y,
    level: _level,
    column: _column,
    row: _row,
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
  const bbox = tileBox(grid, options);
  if (!(Number.isFinite(pixelRatio) && pixelRatio > 0)) {
    throw new RangeError(`pixelRatio has to be more than 0, got ${pixelRatio}`);
  }
  if (bgcolor !== undefined && !/^#[0-9a-f]{6}$/i.test(bgcolor)) {
    throw new RangeError(`bgcolor has to be #RRGGBB, got "${bgcolor}"`);
  }
  // `tileBox` throws when there is no such tile.
  const [width, height] = findTile(grid, options)?.level.tileSize ?? [0, 0];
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

/** The tiles around one that the grid has. */
export function tilesToDrawAhead(grid: TileGrid, tile: Tile): Around {
  return {
    level: findTile(grid, tile)?.level.id ?? "",
    boxes: tilesAround(grid, tile).map((other) => tileBox(grid, other)),
  };
}
