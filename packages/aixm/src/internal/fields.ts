/** What clicks and WFS give of a feature. */
import type { AixmProperties } from "@aixm-ts/geojson";
import { chartStyle, chartSymbol } from "@aixm-ts/symbols";
import type { FeatureField, FeatureValue } from "@map-worker/core/plugin";

import { limitOf } from "./limits.js";
import type { Stretch } from "./stretch.js";
import { parentAt, textAt } from "./values.js";

/** The type of each field, in their order. */
const TYPES = {
  file: "string",
  identifier: "string",
  type: "string",
  label: "string",
  designator: "string",
  name: "string",
  kind: "string",
  lower: "string",
  upper: "string",
  lowerFeet: "number",
  upperFeet: "number",
  isChanged: "boolean",
  changes: "string",
  changedBy: "string",
  validFrom: "dateTime",
  validTo: "dateTime",
  // As JSON.
  properties: "string",
} as const satisfies Readonly<Record<string, FeatureField["type"]>>;

export type Fields = Readonly<Record<keyof typeof TYPES, FeatureValue>>;

export const FIELDS: readonly FeatureField[] = Object.entries(TYPES).map(([name, type]) => ({
  name,
  type,
}));

/** `RunwayDirection` as `Runway direction`. */
const words = (type: string): string => {
  const [first = "", ...others] = type.split(/(?<=[a-z])(?=[A-Z])/);
  return [first, ...others.map((word) => word.toLowerCase())].join(" ");
};

/** `null` when it is open, and for a year that has no text. */
const timeText = (time: number): string | null =>
  Math.abs(time) <= 8.64e15 ? new Date(time).toISOString() : null;

/** Makes the fields of a feature of a file. */
export function fieldsOf(
  file: string,
  properties: AixmProperties,
  { from, until }: Stretch,
): Fields {
  const {
    "@type": type,
    "@identifier": identifier,
    "@geometry": place,
    "@changes": changes = [],
  } = properties;
  const limits = parentAt(properties, place ?? "");
  const [lower, upper] = [limitOf(limits, "lowerLimit"), limitOf(limits, "upperLimit")];
  const designator = textAt(properties, "designator");
  const name = textAt(properties, "name");
  const drawn = chartSymbol(properties) ?? chartStyle(properties);
  const names = [designator, name].filter((one) => one !== null);
  // The charts have it in the label of areas, and beside a symbol.
  const label = drawn?.label ?? words(type);
  return {
    file,
    identifier: identifier ?? null,
    type,
    label:
      names.length === 0 || names.some((one) => label.includes(one))
        ? label
        : `${label} ${names[0]}`,
    designator,
    name,
    kind: textAt(properties, "type"),
    lower: lower.text,
    upper: upper.text,
    lowerFeet: lower.feet,
    upperFeet: upper.feet,
    isChanged: changes.length > 0,
    changes: changes.length > 0 ? changes.join(", ") : null,
    // The layer knows it, since it depends on others.
    changedBy: null,
    validFrom: timeText(from),
    validTo: timeText(until),
    properties: JSON.stringify(
      Object.fromEntries(Object.entries(properties).filter(([key]) => !key.startsWith("@"))),
    ),
  };
}
