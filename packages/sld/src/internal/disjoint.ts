/** Finds out whether two rules can never fit the same feature. */
import type { FeatureFilter } from "@map-worker/core/protocol";

type Comparison = Extract<FeatureFilter, { readonly value: unknown }>;

/** Below 0 when `a` comes first. Nothing when that depends on what the field is. */
function order(a: Comparison["value"], b: Comparison["value"]): number | undefined {
  const [x, y] = [a, b].map((value) => (String(value).trim() === "" ? Number.NaN : Number(value)));
  if (x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)) {
    return x - y;
  }
  return a === b ? 0 : undefined;
}

const FITS: Readonly<Record<Comparison["op"], (gap: number) => boolean>> = {
  "=": (gap) => gap === 0,
  "<>": (gap) => gap !== 0,
  "<": (gap) => gap < 0,
  "<=": (gap) => gap <= 0,
  ">": (gap) => gap > 0,
  ">=": (gap) => gap >= 0,
};
const isBelow = ({ op }: Comparison): boolean => op === "<" || op === "<=";
const isAbove = ({ op }: Comparison): boolean => op === ">" || op === ">=";

function neverBoth(a: Comparison, b: Comparison): boolean {
  const between = order(a.value, b.value);
  if (a.op === "=") {
    // Two texts that differ are never equal, whatever their order is.
    return between === undefined ? b.op === "=" : !FITS[b.op](between);
  }
  if (b.op === "=") {
    return neverBoth(b, a);
  }
  if (between === undefined || !((isBelow(a) && isAbove(b)) || (isAbove(a) && isBelow(b)))) {
    return false;
  }
  const gap = isBelow(a) ? -between : between;
  return gap > 0 || (gap === 0 && !(a.op.endsWith("=") && b.op.endsWith("=")));
}

/** The text that all have at the beginning that fit a condition. Nothing when it is not about text. */
function beginOf(
  filter: FeatureFilter,
): { readonly text: string; readonly isAll: boolean } | undefined {
  if (filter.op === "like") {
    return { text: filter.pattern.split(/[%_]/)[0] ?? "", isAll: false };
  }
  // A number can be written in several ways.
  return filter.op === "=" && order(filter.value, 0) === undefined
    ? { text: String(filter.value), isAll: true }
    : undefined;
}

function beginInOtherWays(a: FeatureFilter, b: FeatureFilter): boolean {
  const [one, other] = [beginOf(a), beginOf(b)];
  if (one === undefined || other === undefined) {
    return false;
  }
  return (
    (one.isAll || !other.text.startsWith(one.text)) &&
    (other.isAll || !one.text.startsWith(other.text))
  );
}

/** Whether no feature can fit both. When it is not certain, this is `false`. */
export function areDisjoint(a: FeatureFilter, b: FeatureFilter): boolean {
  if (a.op === "or") {
    return a.filters.every((one) => areDisjoint(one, b));
  }
  if (b.op === "or") {
    return areDisjoint(b, a);
  }
  if (a.op === "and") {
    return a.filters.some((one) => areDisjoint(one, b));
  }
  if (b.op === "and") {
    return areDisjoint(b, a);
  }
  if (!("field" in a) || !("field" in b) || a.field !== b.field) {
    return false;
  }
  if ("value" in a && "value" in b) {
    return neverBoth(a, b);
  }
  if (a.op === "like" || b.op === "like") {
    if (beginInOtherWays(a, b)) {
      return true;
    }
  }
  // What has no value fits no comparison.
  return (a.op === "isNull") !== (b.op === "isNull");
}
