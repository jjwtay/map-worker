import { checkDrawOptions, type DrawOptions } from "@map-worker/core/protocol";
import { findTile, type Tile, tileBox, type TileGrid, tileImage, tilesAround } from "@wmts-ts/grid";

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
  checkDrawOptions({ ...rest, layers, styles });
  return {
    ...rest,
    layers,
    ...(style !== undefined && { styles: [style] }),
    ...(styles !== undefined && { styles }),
    ...tileImage(grid, options, rest.pixelRatio),
  };
}

/** The tiles around one that the grid has. */
export function tilesToDrawAhead(grid: TileGrid, tile: Tile): Around {
  return {
    level: findTile(grid, tile)?.level.id ?? "",
    boxes: tilesAround(grid, tile).map((other) => tileBox(grid, other)),
  };
}
