/** Checks of the options that several protocols have, before anything is sent. */
import type { DrawOptions, InfoOptions } from "../types.js";

/** `Options`, where those that can be left out can be `undefined` too. */
type Checked<Options> = { readonly [Name in keyof Options]: Options[Name] | undefined };

/**
 * Checks what a map of every protocol has: that there are layers, a style for each of them if
 * there are any, a `pixelRatio` above 0, and a `bgcolor` as `#RRGGBB`. The box and the size are up
 * to the protocol, since it often makes them itself.
 *
 * @param options - The options of a map. Others than these four are not looked at.
 * @throws RangeError when one of them cannot be right.
 *
 * @example
 * ```ts
 * import { checkDrawOptions } from "@map-worker/core/protocol";
 *
 * checkDrawOptions({ layers: ["roads"], pixelRatio: 0 }); // throws a RangeError
 * ```
 */
export function checkDrawOptions(
  options: Pick<DrawOptions, "layers"> &
    Checked<Pick<DrawOptions, "styles" | "pixelRatio" | "bgcolor">>,
): void {
  const { layers, styles, pixelRatio = 1, bgcolor } = options;
  if (layers.length === 0) {
    throw new RangeError("layers has to have at least one item");
  }
  if (styles !== undefined && styles.length !== layers.length) {
    const message = `styles has to have an item for each of the ${layers.length} layers, got ${styles.length}`;
    throw new RangeError(message);
  }
  if (!(Number.isFinite(pixelRatio) && pixelRatio > 0)) {
    throw new RangeError(`pixelRatio has to be more than 0, got ${pixelRatio}`);
  }
  if (bgcolor !== undefined && !/^#[0-9a-f]{6}$/i.test(bgcolor)) {
    throw new RangeError(`bgcolor has to be #RRGGBB, got "${bgcolor}"`);
  }
}

/**
 * Checks what a question about a pixel has beside the map: that `queryLayers` is not empty, and
 * that `featureCount` is a whole number from 1. Whether the pixel is in the image is up to the
 * protocol, which knows what the position is of.
 *
 * @param options - The options of the question. Others than these two are not looked at.
 * @throws RangeError when one of them cannot be right.
 *
 * @example
 * ```ts
 * import { checkInfoOptions } from "@map-worker/core/protocol";
 *
 * checkInfoOptions({ queryLayers: ["roads"], featureCount: 0 }); // throws a RangeError
 * ```
 */
export function checkInfoOptions(
  options: Checked<Pick<InfoOptions, "queryLayers" | "featureCount">>,
): void {
  const { queryLayers, featureCount = 1 } = options;
  if (queryLayers?.length === 0) {
    throw new RangeError("queryLayers has to have at least one item");
  }
  if (!(Number.isInteger(featureCount) && featureCount > 0)) {
    throw new RangeError(`featureCount has to be a whole number from 1, got ${featureCount}`);
  }
}
