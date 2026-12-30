import type { FeatureField } from "@map-worker/core/plugin";
import { checkRules } from "@map-worker/toolkit/drawing";
import { PROPERTY_FILTERS, propertyTest } from "@map-worker/toolkit/store";

/** Finds out whether the rules can be used with the fields of a table. */
export async function checkFields(
  layer: Parameters<typeof checkRules>[0],
  fields: readonly FeatureField[],
): Promise<void> {
  await checkRules(layer, { fields, filters: PROPERTY_FILTERS }, async (filter) =>
    propertyTest(filter, fields),
  );
}
