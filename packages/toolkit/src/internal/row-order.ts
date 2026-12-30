import type { FeatureField, FeatureQuery } from "@map-worker/core/plugin";

import type { Row } from "./row.js";
import { comparable } from "./values.js";

/**
 * Rows in the order of some fields, and then of their ids. As Postgres does, `null` is taken as larger
 * than all others.
 */
export function sorted(
  rows: readonly Row[],
  sortBy: FeatureQuery["sortBy"],
  fields: readonly FeatureField[],
): readonly Row[] {
  const keys = (sortBy ?? []).map(({ field, descending = false }) => {
    const type = fields.find(({ name }) => name === field)?.type ?? "string";
    return { field, type, sign: descending ? -1 : 1 };
  });
  return rows.toSorted((a, b) => {
    for (const { field, type, sign } of keys) {
      const [x, y] = [a, b].map(({ properties }) => comparable(properties[field] ?? null, type));
      if (x !== y) {
        return sign * (y === undefined || (x !== undefined && x < y) ? -1 : 1);
      }
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
