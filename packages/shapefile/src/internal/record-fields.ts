/** The fields of a table, as WFS has them. */
import type { FeatureField, FeatureValue } from "@map-worker/core/plugin";
import type { Attributes, DbfField } from "@shapefile-ts/parser";

/** The types of a `.dbf` that are not text. Those with `N` depend on their decimals. */
const TYPES: ReadonlyMap<string, FeatureField["type"]> = new Map([
  ["B", "number"],
  ["D", "date"],
  ["F", "number"],
  ["I", "integer"],
  ["L", "boolean"],
  ["T", "dateTime"],
  ["Y", "number"],
]);

export function fieldsOf(fields: readonly DbfField[]): readonly FeatureField[] {
  return fields.map(({ name, type, decimals }) => ({
    name,
    type: type === "N" ? (decimals === 0 ? "integer" : "number") : (TYPES.get(type) ?? "string"),
  }));
}

/** The value of a field. Large integers are rounded already, so there is no `bigint`. */
export function valueOf(attributes: Attributes, name: string): FeatureValue {
  const value = Object.hasOwn(attributes, name) ? attributes[name] : null;
  return typeof value === "bigint" ? Number(value) : (value ?? null);
}

/** As Postgres and `@map-worker/features` do, `null` is taken as larger than all others. */
export function compareValues(a: FeatureValue, b: FeatureValue): number {
  if (a === b) {
    return 0;
  }
  return b === null || (a !== null && a < b) ? -1 : 1;
}
