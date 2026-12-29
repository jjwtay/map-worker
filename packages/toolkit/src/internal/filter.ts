/** Runs filters on features. */
import {
  type BoundingBox,
  type FeatureField,
  type FeatureFilter,
  type FeatureValue,
  MapWorkerError,
} from "@map-worker/core/plugin";

import { around } from "./edge-tree.js";
import { spatialTestOf } from "./spatial.js";
import { comparable, expected } from "./values.js";

/** Those of {@link FILTERS} that only look at properties. */
export const PROPERTY_FILTERS = [
  "and",
  "or",
  "not",
  "=",
  "<>",
  "<",
  "<=",
  ">",
  ">=",
  "like",
  "isNull",
] as const satisfies readonly FeatureFilter["op"][];

/** The conditions that there are here. */
export const FILTERS = [
  ...PROPERTY_FILTERS,
  "intersects",
  "disjoint",
  "within",
  "contains",
  "dwithin",
] as const satisfies readonly FeatureFilter["op"][];

type Properties = Readonly<Record<string, FeatureValue>>;

/** What a condition can be about. */
export interface Tested {
  readonly properties: Properties;
  readonly wkb: Uint8Array | undefined;
  readonly box?: BoundingBox;
}

/** A filter that is ready to be used. */
export interface Condition {
  /** As in SQL, it is not known whether `null` fulfills a condition: then it gives `undefined`. */
  readonly test: (feature: Tested) => boolean | undefined;
  /** What the box of each feature touches that fulfills it. Without it, any can. */
  readonly box?: BoundingBox;
  /** Whether it looks at geometries, which takes longer. */
  readonly isSpatial: boolean;
}

type Comparison = Extract<FeatureFilter, { readonly value: unknown }>;

const COMPARE: Readonly<
  Record<Comparison["op"], (a: number | string, b: number | string) => boolean>
> = {
  "=": (a, b) => a === b,
  "<>": (a, b) => a !== b,
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
};

function patternOf(like: string): RegExp {
  const source = like
    .replaceAll(/[\\^$.*+?()[\]{}|]/g, "\\$&")
    .replaceAll("%", ".*")
    .replaceAll("_", ".");
  return new RegExp(`^${source}$`, "su");
}

/** How large a box is, to find the one with the fewest features. */
const sizeOf = ([west, south, east, north]: BoundingBox): number => east - west + (north - south);

/** The smallest of the boxes, when there are any. */
export function smallest(boxes: readonly (BoundingBox | undefined)[]): BoundingBox | undefined {
  return boxes
    .filter((box) => box !== undefined)
    .reduce<BoundingBox | undefined>(
      (best, box) => (best === undefined || sizeOf(box) < sizeOf(best) ? box : best),
      undefined,
    );
}

/** All or one of the conditions, those first that are fast. */
function combined(op: "and" | "or", all: readonly Condition[]): Condition {
  const conditions = all.toSorted((a, b) => Number(a.isSpatial) - Number(b.isSpatial));
  const decides = op === "or";
  const test: Condition["test"] = (feature) => {
    let isKnown = true;
    for (const condition of conditions) {
      const result = condition.test(feature);
      if (result === decides) {
        return decides;
      }
      isKnown &&= result !== undefined;
    }
    return isKnown ? !decides : undefined;
  };
  const boxes = conditions.map(({ box }) => box).filter((box) => box !== undefined);
  // A feature that touches two boxes need not touch what is in both, so one of them has to do.
  const box =
    op === "and" ? smallest(boxes) : boxes.length === conditions.length ? around(boxes) : undefined;
  return {
    test,
    ...(box !== undefined && { box }),
    isSpatial: conditions.some(({ isSpatial }) => isSpatial),
  };
}

/** A condition on the properties. */
const onProperties = (test: (properties: Properties) => boolean | undefined): Condition => ({
  test: ({ properties }) => test(properties),
  isSpatial: false,
});

/** Makes a condition of a filter. */
export function conditionOf(filter: FeatureFilter, fields: readonly FeatureField[]): Condition {
  switch (filter.op) {
    case "and":
    case "or":
      return combined(
        filter.op,
        filter.filters.map((one) => conditionOf(one, fields)),
      );
    case "not": {
      const { test, isSpatial } = conditionOf(filter.filter, fields);
      return {
        test: (feature) => {
          const result = test(feature);
          return result === undefined ? undefined : !result;
        },
        isSpatial,
      };
    }
    case "isNull":
      return onProperties((properties) => (properties[filter.field] ?? null) === null);
    case "like": {
      const pattern = patternOf(filter.pattern);
      return onProperties((properties) => {
        const value = properties[filter.field] ?? null;
        return value === null ? undefined : pattern.test(String(value));
      });
    }
    case "=":
    case "<>":
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const { field, op } = filter;
      const type = fields.find(({ name }) => name === field)?.type ?? "string";
      const wanted = expected(filter.value, type);
      if (wanted === undefined) {
        const message = `"${field}" is of the type "${type}", and cannot be compared with "${String(filter.value)}"`;
        throw new MapWorkerError("InvalidFilter", message);
      }
      const compare = COMPARE[op];
      return onProperties((properties) => {
        const value = comparable(properties[field] ?? null, type);
        return value === undefined ? undefined : compare(value, wanted);
      });
    }
    default: {
      const spatial = spatialTestOf(filter);
      if (spatial === undefined) {
        throw new MapWorkerError("InvalidFilter", `"${filter.op}" is not possible here`);
      }
      const { test, box } = spatial;
      return {
        test: (feature) =>
          feature.wkb === undefined ? undefined : test({ wkb: feature.wkb, box: feature.box }),
        ...(box !== undefined && { box }),
        isSpatial: true,
      };
    }
  }
}

/**
 * Makes a function that tests properties, for features that are not in a store.
 *
 * @param filter - It has conditions of {@link PROPERTY_FILTERS} only.
 * @param fields - The fields that there are, with their types.
 * @returns Whether some properties meet it. As in SQL, `null` meets no comparison.
 * @throws MapWorkerError when it has another condition, or a value that does not fit its field.
 */
export function propertyTest(
  filter: FeatureFilter,
  fields: readonly FeatureField[],
): (properties: Readonly<Record<string, FeatureValue>>) => boolean {
  const { test, isSpatial } = conditionOf(filter, fields);
  if (isSpatial) {
    throw new MapWorkerError("InvalidFilter", "A condition with a geometry is not possible here");
  }
  return (properties) => test({ properties, wkb: undefined }) === true;
}
