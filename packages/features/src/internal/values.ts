/** The values of properties: whether they fit their field, and how they compare. */
import type { FeatureField, FeatureValue } from "@map-worker/core/plugin";

/** Something to compare with `<`, for a value that fits the type. Otherwise `undefined`. */
export function comparable(
  value: FeatureValue,
  type: FeatureField["type"],
): number | string | undefined {
  switch (type) {
    case "string":
      return typeof value === "string" ? value : undefined;
    case "integer":
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "boolean":
      return typeof value === "boolean" ? Number(value) : undefined;
    case "date":
    case "dateTime": {
      const time =
        value instanceof Date
          ? value.getTime()
          : typeof value === "string"
            ? Date.parse(value)
            : Number.NaN;
      return Number.isNaN(time) ? undefined : time;
    }
  }
}

/**
 * The value of a condition, as {@link comparable} gives it. Numbers and booleans can also be text here,
 * since that is all that some formats have, such as those with XML.
 */
export function expected(
  value: FeatureValue,
  type: FeatureField["type"],
): number | string | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  if (text !== "" && (type === "integer" || type === "number")) {
    return comparable(Number(text), type);
  }
  if (type === "boolean" && (text === "true" || text === "false")) {
    return Number(text === "true");
  }
  return comparable(value, type);
}

/** What is wrong with a value, to go on after the name of a feature. */
export function problemOf(
  value: FeatureValue,
  { name, type, required = false }: FeatureField,
): string | undefined {
  if (value === null) {
    return required ? `has no "${name}", which is required` : undefined;
  }
  return comparable(value, type) === undefined || (type === "integer" && !Number.isInteger(value))
    ? `has a "${name}" that is not of the type "${type}"`
    : undefined;
}
