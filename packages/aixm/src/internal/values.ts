/** Goes through the properties of AIXM, which are of many types and can be missing. */

/** The value with a name, when `from` is an object that has it. */
export const valueAt = (from: unknown, name: string): unknown =>
  typeof from === "object" && from !== null && Object.hasOwn(from, name)
    ? (from as Readonly<Record<string, unknown>>)[name]
    : undefined;

/** The object that has the value at a path such as `geometryComponent[0].theAirspaceVolume.x`. */
export function parentAt(from: unknown, path: string): unknown {
  const steps = path.split(/[.[\]]+/).filter((step) => step !== "");
  return steps.slice(0, -1).reduce(valueAt, from);
}

/** A text, also of an element with attributes, or `null`. */
export function textAt(from: unknown, name: string): string | null {
  const found = valueAt(from, name);
  const text = typeof found === "object" ? valueAt(found, "value") : found;
  return typeof text === "string" && text !== "" ? text : null;
}
