/** The fields of the placemarks of a file, for WFS: which there are, and the value of each. */
import type { FeatureField, FeatureValue } from "@map-worker/core/plugin";

import type { KmlFeature } from "./overlay.js";

type Type = "string" | "integer" | "number" | "boolean";

/** What each file has. */
export const FIRST_FIELDS = [
  { name: "node", type: "integer" },
  { name: "name", type: "string" },
  { name: "description", type: "string" },
] as const satisfies readonly FeatureField[];

/** Each feature has a value for each field, so with very many of them the memory would run out. */
const MOST_FIELDS = 1000;

/** The types of a `Schema`. All others are text. */
const TYPES: ReadonlyMap<string, Type> = new Map([
  ["int", "integer"],
  ["uint", "integer"],
  ["short", "integer"],
  ["ushort", "integer"],
  ["float", "number"],
  ["double", "number"],
  ["bool", "boolean"],
]);

const BOOLEANS: ReadonlyMap<string, boolean> = new Map([
  ["1", true],
  ["true", true],
  ["0", false],
  ["false", false],
]);

const FIRST_NAMES: ReadonlySet<string> = new Set(FIRST_FIELDS.map(({ name }) => name));

/**
 * The name of the field for a value of the extended data. Those that mean something else have
 * `data.` in front, and so have those that would be the same as one of them then.
 */
export function fieldNameOf(name: string): string {
  const inner = name.replace(/^(?:data\.)+/, "");
  const isTaken =
    inner === "" ||
    FIRST_NAMES.has(inner) ||
    inner.startsWith("kml.") ||
    // Every object has these, such as `constructor`.
    inner in Object.prototype;
  return isTaken ? `data.${name}` : name;
}

/** A type that has the values of both. */
function common(a: Type, b: Type): Type {
  if (a === b) {
    return a;
  }
  const isNumber = [a, b].every((type) => type === "integer" || type === "number");
  return isNumber ? "number" : "string";
}

/** A text as a value of a type, or `undefined` when it is not one. */
function valueOf(text: string, type: Type): FeatureValue | undefined {
  const value = text.trim();
  if (type === "string") {
    return text;
  }
  if (value === "") {
    return null;
  }
  if (type === "boolean") {
    return BOOLEANS.get(value.toLowerCase());
  }
  const number = Number(value);
  const fits = type === "integer" ? Number.isInteger(number) : Number.isFinite(number);
  return fits ? number : undefined;
}

/** The types in the schemas of a document, and of those in it. */
function typesIn(feature: KmlFeature, types = new Map<string, Type>()): ReadonlyMap<string, Type> {
  if (feature.kind === "Document") {
    for (const { SimpleField = [] } of feature.Schema ?? []) {
      for (const { name = "", type = "" } of SimpleField) {
        const field = fieldNameOf(name);
        const own = TYPES.get(type.trim()) ?? "string";
        types.set(field, common(types.get(field) ?? own, own));
      }
    }
  }
  if (feature.kind === "Document" || feature.kind === "Folder") {
    for (const child of feature.AbstractFeatureGroup ?? []) {
      typesIn(child, types);
    }
  }
  return types;
}

function extendedDataOf(feature: KmlFeature) {
  if ("AbstractExtendedDataGroup" in feature) {
    const data = feature.AbstractExtendedDataGroup;
    return data?.kind === "ExtendedData" ? data : undefined;
  }
  return "ExtendedData" in feature ? feature.ExtendedData : undefined;
}

/** What KML itself says of a placemark, besides its name and description. */
function ownTexts(feature: KmlFeature, times: unknown): readonly [string, string | undefined][] {
  const { address, phoneNumber, AbstractTimePrimitiveGroup: time } = feature;
  const span = time?.kind === "TimeSpan" ? time : undefined;
  return [
    ["kml.address", address],
    ["kml.phoneNumber", phoneNumber],
    ["kml.timestamp", time?.kind === "TimeStamp" ? time.when : undefined],
    ["kml.begin", span?.begin],
    ["kml.end", span?.end],
    ["kml.times", times === undefined ? undefined : JSON.stringify(times)],
  ];
}

/** The extended data of a placemark, as it is in the file. */
function dataTexts(feature: KmlFeature): readonly [string, string | undefined][] {
  const { Data = [], SchemaData = [] } = extendedDataOf(feature) ?? {};
  return [
    ...Data.map(({ name = "", value }) => [fieldNameOf(name), value] as [string, string]),
    ...SchemaData.flatMap(({ SimpleData = [], SimpleArrayData = [] }) => [
      ...SimpleData.map(({ name, value }) => [fieldNameOf(name), value] as [string, string]),
      ...SimpleArrayData.map(
        ({ name = "", value = [] }) =>
          [fieldNameOf(name), JSON.stringify(value)] as [string, string],
      ),
    ]),
  ];
}

/** The fields that were found so far, after the first ones. */
export class Fields {
  readonly #types = new Map<string, Type>();
  readonly #problem: () => void;
  #added: FeatureField[] = [];

  /** @param problem - Is called for each value that cannot be kept. */
  constructor(problem: () => void) {
    this.#problem = problem;
  }

  /** Adds the fields of the schemas in a piece of the file. The type of a field never changes. */
  addSchemas(root: KmlFeature): void {
    for (const [name, type] of typesIn(root)) {
      this.#typeOf(name, type);
    }
  }

  /**
   * The values of a placemark, by the names of their fields.
   *
   * @param times - The times of the positions of a track.
   */
  read(feature: KmlFeature, times: unknown): Readonly<Record<string, FeatureValue>> {
    const values: [string, FeatureValue][] = [];
    for (const [name, text] of [...ownTexts(feature, times), ...dataTexts(feature)]) {
      if (text === undefined) {
        continue;
      }
      const type = this.#typeOf(name, "string");
      const value = type === undefined ? undefined : valueOf(text, type);
      if (value === undefined) {
        this.#problem();
      } else {
        values.push([name, value]);
      }
    }
    return Object.fromEntries(values);
  }

  /** The fields that are new since the last time. */
  takeAdded(): readonly FeatureField[] {
    const added = this.#added;
    this.#added = [];
    return added;
  }

  /** The type of a field, which is added when it is new. `undefined` when there are too many. */
  #typeOf(name: string, type: Type): Type | undefined {
    const known = this.#types.get(name);
    if (known !== undefined || this.#types.size >= MOST_FIELDS) {
      return known;
    }
    this.#types.set(name, type);
    this.#added.push({ name, type });
    return type;
  }
}
