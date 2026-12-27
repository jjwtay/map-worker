import type { FeatureEdit } from "@map-worker/core/protocol";

import type { TransactionOptions } from "../types.js";

/** The edits of a transaction in their order: what is inserted comes last. */
export function editsOf({
  insert = [],
  update = [],
  delete: remove = [],
}: TransactionOptions): readonly FeatureEdit[] {
  return [
    ...remove.map(({ typeName, id }): FeatureEdit => ({ type: "delete", layer: typeName, id })),
    ...update.map(({ typeName, id, geometry, properties }): FeatureEdit => ({
      type: "update",
      layer: typeName,
      id,
      ...(geometry !== undefined && { geometry }),
      ...(properties !== undefined && { properties }),
    })),
    ...insert.map(({ typeName, id, geometry, properties }): FeatureEdit => ({
      type: "insert",
      layer: typeName,
      feature: { geometry, properties, ...(id !== undefined && { id }) },
    })),
  ];
}
