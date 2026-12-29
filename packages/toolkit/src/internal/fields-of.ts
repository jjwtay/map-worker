import type { FeatureField } from "@map-worker/core/plugin";

/**
 * The fields of a layer from an object with their types, in its order. With a `Record` of the names
 * of your properties, TypeScript finds one that you forgot.
 *
 * @example
 * ```ts
 * const FIELDS = fieldsOf({ name: "string", observedAt: "dateTime" });
 * ```
 */
export function fieldsOf(
  types: Readonly<Record<string, FeatureField["type"]>>,
): readonly FeatureField[] {
  return Object.entries(types).map(([name, type]) => ({ name, type }));
}
