/** The limits of an airspace or a route, such as `5000 FT MSL`. */
import { valueAt } from "./values.js";

export interface Limit {
  readonly text: string | null;
  /** In feet, as far as the unit is known. What it is measured from is only in the text. */
  readonly feet: number | null;
}

const NONE: Limit = { text: null, feet: null };
const METERS_PER_FOOT = 0.3048;

/** How many feet a unit has. */
const FEET: ReadonlyMap<unknown, number> = new Map([
  ["FT", 1],
  ["FL", 100],
  ["M", 1 / METERS_PER_FOOT],
  // A standard metric level, in tens of meters.
  ["SM", 10 / METERS_PER_FOOT],
]);

/**
 * Reads a limit.
 *
 * @param from - The properties that have it.
 * @param name - Such as `lowerLimit`, beside whose value there is a `lowerLimitReference`.
 */
export function limitOf(from: unknown, name: string): Limit {
  const limit = valueAt(from, name);
  const uom = valueAt(limit, "uom");
  const written = typeof limit === "object" ? valueAt(limit, "value") : limit;
  if (written === null || written === undefined || written === "") {
    return NONE;
  }
  const value = Number(written);
  if (Number.isNaN(value)) {
    // Words such as GND, UNL, FLOOR and CEILING.
    return { text: String(written), feet: written === "GND" ? 0 : null };
  }
  const reference = valueAt(from, `${name}Reference`);
  const isLevel = uom === "FL" || uom === "SM";
  const text = isLevel
    ? `${String(uom)} ${value}`
    : [value, uom, reference].filter((part) => typeof part !== "object" && part).join(" ");
  const feet = FEET.get(uom);
  return { text, feet: feet === undefined ? null : Math.round(value * feet) };
}
