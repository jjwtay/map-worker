/** Runs filters on the properties of features. */
import {
  type FeatureField,
  type FeatureFilter,
  type FeatureValue,
  MapWorkerError,
} from "@map-worker/core/plugin";

import { comparable } from "./values.js";

/** The conditions that there are here. */
export const FILTERS = [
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

type Properties = Readonly<Record<string, FeatureValue>>;

/** As in SQL, it is not known whether `null` fulfills a condition: then it gives `undefined`. */
type Test = (properties: Properties) => boolean | undefined;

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

/** Makes a function of a filter. */
export function testOf(filter: FeatureFilter, fields: readonly FeatureField[]): Test {
  switch (filter.op) {
    case "and": {
      const tests = filter.filters.map((one) => testOf(one, fields));
      return (properties) => {
        const results = tests.map((test) => test(properties));
        return results.includes(false) ? false : results.includes(undefined) ? undefined : true;
      };
    }
    case "or": {
      const tests = filter.filters.map((one) => testOf(one, fields));
      return (properties) => {
        const results = tests.map((test) => test(properties));
        return results.includes(true) ? true : results.includes(undefined) ? undefined : false;
      };
    }
    case "not": {
      const test = testOf(filter.filter, fields);
      return (properties) => {
        const result = test(properties);
        return result === undefined ? undefined : !result;
      };
    }
    case "isNull":
      return (properties) => (properties[filter.field] ?? null) === null;
    case "like": {
      const pattern = patternOf(filter.pattern);
      return (properties) => {
        const value = properties[filter.field] ?? null;
        return value === null ? undefined : pattern.test(String(value));
      };
    }
    case "=":
    case "<>":
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const { field, op } = filter;
      const type = fields.find(({ name }) => name === field)?.type ?? "string";
      const expected = comparable(filter.value, type);
      if (expected === undefined) {
        const message = `"${field}" is of the type "${type}", and cannot be compared with "${String(filter.value)}"`;
        throw new MapWorkerError("InvalidFilter", message);
      }
      const compare = COMPARE[op];
      return (properties) => {
        const value = comparable(properties[field] ?? null, type);
        return value === undefined ? undefined : compare(value, expected);
      };
    }
    default:
      throw new MapWorkerError("InvalidFilter", `"${filter.op}" is not possible here`);
  }
}
