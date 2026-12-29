/** Draws the symbols of a legend, with the code that draws the map. */
import type { FeatureGeometry, LegendEntry, LegendRequest } from "@map-worker/core/plugin";

import type { TitledLook } from "./layer-style.js";
import type { Look } from "./look.js";
import { drawShapes } from "./renderer.js";
import { writeWkb } from "./wkb.js";

/** What a symbol of a legend can be. */
export type SymbolKind = "point" | "line" | "area";

/** The geometry of a symbol, on a map whose units are the pixels of its image. */
function symbolOf(
  kind: SymbolKind,
  { strokeWidth }: Look,
  { width, height, pixelRatio }: LegendRequest,
): FeatureGeometry {
  const middle = height / 2;
  if (kind === "point") {
    return { type: "Point", coordinates: [width / 2, middle] };
  }
  // All of the outline is in the image, with a pixel beside it.
  const inset = Math.min((strokeWidth / 2 + 1) * pixelRatio, width / 2, middle);
  const [right, top] = [width - inset, height - inset];
  return kind === "line"
    ? {
        type: "LineString",
        coordinates: [
          [inset, middle],
          [right, middle],
        ],
      }
    : {
        type: "Polygon",
        coordinates: [
          [
            [inset, inset],
            [right, inset],
            [right, top],
            [inset, top],
            [inset, inset],
          ],
        ],
      };
}

async function draw(
  kind: SymbolKind,
  look: Look,
  request: LegendRequest,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const { width, height, pixelRatio } = request;
  const { wkb } = writeWkb(symbolOf(kind, look, request));
  // In this CRS, nothing is converted.
  const view = {
    crs: "EPSG:4326",
    bbox: [0, 0, width, height],
    width,
    height,
    pixelRatio,
  } as const;
  return drawShapes([{ id: "", wkb }], [look], view, signal);
}

/**
 * Draws the symbols of a legend: one for each look, but for those that are the same or cannot be
 * seen.
 *
 * @param looks - What there is to say, as {@link LayerStyle.legend} gives it.
 * @param kindOf - Says what the features are that have a look.
 * @param request - What the plugin was asked for.
 * @param signal - Stops it.
 */
export async function legendEntries(
  looks: readonly TitledLook[],
  kindOf: (titled: TitledLook) => Promise<SymbolKind>,
  request: LegendRequest,
  signal: AbortSignal,
): Promise<readonly LegendEntry[]> {
  const entries = new Map<string, LegendEntry>();
  for (const titled of looks) {
    const { look, title } = titled;
    if (look.fill !== "none" || look.stroke !== "none") {
      const kind = await kindOf(titled);
      const { fill, stroke, strokeWidth, pointRadius } = look;
      const key = JSON.stringify([title, kind, fill, stroke, strokeWidth, pointRadius]);
      if (!entries.has(key)) {
        const image = await draw(kind, look, request, signal);
        entries.set(key, { ...(title !== undefined && { title }), image });
      }
    }
  }
  return [...entries.values()];
}
