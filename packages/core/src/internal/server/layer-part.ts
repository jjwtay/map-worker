import type { LayerPlugin, RenderRequest } from "../../plugin-types.js";
import type { DrawOptions } from "../../types.js";
import type { Offered, Registry } from "./registry.js";

/** What a plugin is only told when it has to draw. */
export type OnlyForDrawing = Pick<RenderRequest, "isAhead" | "labels">;

/** One layer of a map, and who draws it. */
export interface LayerPart {
  readonly plugin: LayerPlugin;
  readonly queryable: boolean;
  readonly part: RenderRequest;
}

/**
 * Finds each layer first, so that a request that is wrong does not reach a plugin.
 *
 * @param drawing - What only matters when the layers are drawn.
 */
export function findLayers(
  registry: Registry,
  request: DrawOptions,
  offered: Offered,
  drawing: OnlyForDrawing = {},
): readonly LayerPart[] {
  const { layers, styles, crs, bbox, width, height, pixelRatio = 1 } = request;
  const { time, elevation, dimensions } = request;
  return layers.map((layer, index) => {
    const style = styles?.[index] ?? "";
    const { plugin, queryable } = registry.find(layer, style, crs, offered);
    const part: RenderRequest = {
      layer,
      ...(style !== "" && { style }),
      crs,
      bbox,
      width,
      height,
      pixelRatio,
      ...(time !== undefined && { time }),
      ...(elevation !== undefined && { elevation }),
      ...(dimensions !== undefined && { dimensions }),
      ...drawing,
    };
    return { plugin, queryable, part };
  });
}
