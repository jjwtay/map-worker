/** Makes the features of a layer from GeoJSON, which can be anything. */
import type {
  FeatureField,
  FeatureGeometry,
  FeatureValue,
  MapFeature,
} from "@map-worker/core/plugin";
import type { StoreLayer } from "@map-worker/toolkit/store";

import type { FeatureData, FeatureLayer } from "../types.js";

type Item = FeatureData["features"][number];

function isData(value: unknown): value is FeatureData {
  return (
    typeof value === "object" &&
    value !== null &&
    "features" in value &&
    Array.isArray(value.features)
  );
}

function typeOf(value: unknown): FeatureField["type"] {
  switch (typeof value) {
    case "number":
      return Number.isInteger(value) ? "integer" : "number";
    case "boolean":
      return "boolean";
    default:
      return "string";
  }
}

/** The type for values of both. */
function common(a: FeatureField["type"], b: FeatureField["type"]): FeatureField["type"] {
  const isNumeric = [a, b].every((type) => type === "integer" || type === "number");
  return a === b ? a : isNumeric ? "number" : "string";
}

function fieldsOf(items: readonly Item[]): readonly FeatureField[] {
  const types = new Map<string, FeatureField["type"] | undefined>();
  for (const { properties } of items) {
    for (const [name, value] of Object.entries(properties ?? {})) {
      const before = types.get(name);
      const type = value === null || value === undefined ? undefined : typeOf(value);
      types.set(
        name,
        before === undefined || type === undefined ? (before ?? type) : common(before, type),
      );
    }
  }
  return [...types].map(([name, type = "string"]) => ({ name, type }));
}

/** A value that a feature can have. What only JSON has becomes text. */
function valueOf(value: unknown, asText: boolean): FeatureValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" || value instanceof Date) {
    return value;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return !asText && (typeof value === "number" || typeof value === "boolean")
    ? value
    : String(value);
}

/** Ids for the features that have none: numbers that no other feature has. */
function idsOf(items: readonly Item[]): readonly string[] {
  const taken = new Set(items.map(({ id }) => `${id ?? ""}`));
  let next = 1;
  return items.map(({ id }) => {
    if (id !== undefined && id !== null) {
      return `${id}`;
    }
    while (taken.has(`${next}`)) {
      next += 1;
    }
    next += 1;
    return `${next - 1}`;
  });
}

async function load(url: string, name: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`the data of "${name}" could not be loaded: ${response.status} for ${url}`);
  }
  return response.json();
}

/** Loads and reads the data of a layer. The store checks its geometries and values. */
export async function readLayer({
  name,
  data = { type: "FeatureCollection", features: [] },
  fields,
}: FeatureLayer): Promise<StoreLayer> {
  const found: unknown =
    typeof data === "string" || data instanceof URL ? await load(`${data}`, name) : data;
  if (!isData(found)) {
    throw new Error(`the data of "${name}" is not a FeatureCollection`);
  }
  const all = fields ?? fieldsOf(found.features);
  // With fields that were asked for, a value of another type is an error, and not made to fit.
  const isText = new Set(
    fields === undefined ? all.filter(({ type }) => type === "string").map((one) => one.name) : [],
  );
  const ids = idsOf(found.features);
  const features = found.features.map(({ geometry, properties }, index): MapFeature => ({
    id: ids[index] ?? "",
    // Whether it is one, the store finds out when it writes it.
    geometry: (geometry ?? null) as FeatureGeometry | null,
    properties: Object.fromEntries(
      all.map((field) => [field.name, valueOf(properties?.[field.name], isText.has(field.name))]),
    ),
  }));
  return { name, fields: all, features };
}
