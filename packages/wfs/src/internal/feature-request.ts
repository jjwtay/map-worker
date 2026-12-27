/** Makes what the core is asked of the options of WFS. */
import type { FeatureQuery, FeatureSelection } from "@map-worker/core/protocol";

import type { GetFeatureOptions, SelectOptions } from "../types.js";

/** How many features a page has. */
export interface PageLimits {
  /** When it is not asked for. */
  readonly defaultCount: number;
  /** At most. */
  readonly maxCount: number;
}

/** Throws when a number cannot be right. */
export function checkWhole(name: string, value: number, least: number): void {
  if (!Number.isSafeInteger(value) || value < least) {
    throw new RangeError(`${name} has to be a whole number from ${least}, got ${value}`);
  }
}

/** Which features to look for, without what cannot be sent. */
export function selectionOf({ typeName, ids, bbox, filter }: SelectOptions): FeatureSelection {
  return {
    layer: typeName,
    ...(ids !== undefined && { ids }),
    ...(bbox !== undefined && { bbox }),
    ...(filter !== undefined && { filter }),
  };
}

/** Which page to give: checked, and within the limits. */
export function queryOf(
  options: GetFeatureOptions,
  { defaultCount, maxCount }: PageLimits,
): FeatureQuery {
  const { properties, geometry, sortBy, count = defaultCount, startIndex = 0 } = options;
  checkWhole("count", count, 0);
  checkWhole("startIndex", startIndex, 0);
  return {
    ...selectionOf(options),
    ...(properties !== undefined && { fields: properties }),
    ...(geometry !== undefined && { geometry }),
    ...(sortBy !== undefined && { sortBy }),
    offset: startIndex,
    limit: Math.min(count, maxCount),
  };
}
