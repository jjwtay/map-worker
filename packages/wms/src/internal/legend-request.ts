/** Checks a request for a legend before it is sent. */
import type { LegendRequest } from "@map-worker/core/protocol";

import type { GetLegendGraphicOptions } from "../types.js";
import { check, cssColor } from "./check.js";
import type { LegendSheet, WmsRequest } from "./messages.js";

/** The width and height of a symbol in pixels of the page. */
const SIZE = 20;

/** The request for the server, with the defaults filled in. */
export function legendRequest(
  options: GetLegendGraphicOptions,
): Extract<WmsRequest, { readonly type: "getLegendGraphic" }> {
  const { layer, style = "", scale, pixelRatio = 1, output = "image" } = options;
  check(
    Number.isFinite(pixelRatio) && pixelRatio > 0,
    `pixelRatio has to be more than 0, got ${pixelRatio}`,
  );
  const usual = Math.max(1, Math.round(SIZE * pixelRatio));
  const { width = usual, height = usual, format, bgcolor, color = "#000000" } = options;
  for (const [name, value] of Object.entries({ width, height })) {
    check(
      Number.isInteger(value) && value > 0,
      `${name} has to be a whole number from 1, got ${value}`,
    );
  }
  check(
    scale === undefined || (Number.isFinite(scale) && scale > 0),
    `scale has to be more than 0, got ${scale}`,
  );
  const legend: LegendRequest = {
    layer,
    ...(style !== "" && { style }),
    ...(scale !== undefined && { scaleDenominator: scale }),
    width,
    height,
    pixelRatio,
  };
  const sheet: LegendSheet = {
    pixelRatio,
    color: cssColor("color", color),
    ...(bgcolor !== undefined && { bgcolor: cssColor("bgcolor", bgcolor) }),
    ...(format !== undefined && { format }),
  };
  return { type: "getLegendGraphic", legend, ...(output === "image" && { sheet }) };
}
