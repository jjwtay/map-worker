/** Turns the filter of a rule into that of a layer. */
import type { FeatureFilter } from "@map-worker/core/protocol";
import { getChildren, isXmlText, TEXT_KEY, type XmlNode } from "@xmlez/adapter";

import type { SldFilter } from "./document.js";

type Condition = NonNullable<
  SldFilter["comparisonOps"] | SldFilter["spatialOps"] | SldFilter["logicOps"]
>;
type Comparison = NonNullable<SldFilter["comparisonOps"]>;
type Between = Extract<Comparison, { readonly kind: "PropertyIsBetween" }>;
type Like = Extract<Comparison, { readonly kind: "PropertyIsLike" }>;
type Expression = Between["expression"];
type Operator = Extract<FeatureFilter, { readonly value: unknown }>["op"];

/** Why a filter cannot be translated, to go on after "its filter". */
export class Untranslatable extends Error {}

const OPERATORS = {
  PropertyIsEqualTo: "=",
  PropertyIsNotEqualTo: "<>",
  PropertyIsLessThan: "<",
  PropertyIsLessThanOrEqualTo: "<=",
  PropertyIsGreaterThan: ">",
  PropertyIsGreaterThanOrEqualTo: ">=",
} as const satisfies Readonly<Record<string, Operator>>;

/** The same with both sides changed. */
const FLIPPED: Readonly<Record<Operator, Operator>> = {
  "=": "=",
  "<>": "<>",
  "<": ">",
  "<=": ">=",
  ">": "<",
  ">=": "<=",
};

const textOf = (nodes: readonly XmlNode[]): string =>
  nodes.map((node) => (isXmlText(node) ? node[TEXT_KEY] : textOf(getChildren(node)))).join("");

/** The name of a field, without the prefix that a style can have. */
function fieldOf(name: string | undefined): string {
  const local = name?.trim().split(":").at(-1);
  if (!local) {
    throw new Untranslatable("has a field without a name");
  }
  return local;
}

const isNumber = (text: string): boolean => text.trim() !== "" && Number.isFinite(Number(text));

/** A field and a value, or the other way around. */
function sidesOf(a: Expression | undefined, b: Expression | undefined) {
  for (const side of [a, b]) {
    if (side !== undefined && side.kind !== "PropertyName" && side.kind !== "Literal") {
      const name = "name" in side ? side.name : side.kind;
      throw new Untranslatable(`calculates with "${name}"`);
    }
  }
  if (a?.kind === "PropertyName" && b?.kind === "Literal") {
    return { field: fieldOf(a.value), value: textOf(b.content ?? []), isFlipped: false };
  }
  if (a?.kind === "Literal" && b?.kind === "PropertyName") {
    return { field: fieldOf(b.value), value: textOf(a.content ?? []), isFlipped: true };
  }
  throw new Untranslatable("compares something else than a field with a value");
}

function compared(
  operator: Operator,
  a: Expression | undefined,
  b: Expression | undefined,
  matchCase = true,
): FeatureFilter {
  const { field, value, isFlipped } = sidesOf(a, b);
  if (!matchCase && !isNumber(value)) {
    throw new Untranslatable("compares text without regard to case");
  }
  const op = isFlipped ? FLIPPED[operator] : operator;
  const filter: FeatureFilter = { op, field, value };
  // In SLD, what has no value differs from any other.
  return op === "<>" ? { op: "or", filters: [filter, { op: "isNull", field }] } : filter;
}

function likeOf(like: Like): FeatureFilter {
  const { PropertyName, Literal, wildCard, singleChar, escape, escapeChar } = like;
  if ("matchCase" in like && like.matchCase === false) {
    throw new Untranslatable("compares text without regard to case");
  }
  const sign = escape ?? escapeChar;
  let pattern = "";
  let isEscaped = false;
  for (const letter of textOf(Literal.content ?? [])) {
    if (!isEscaped && letter === sign) {
      isEscaped = true;
      continue;
    }
    if (!isEscaped && letter === wildCard) {
      pattern += "%";
    } else if (!isEscaped && letter === singleChar) {
      pattern += "_";
    } else if (letter === "%" || letter === "_") {
      throw new Untranslatable(`looks for text with "${letter}", which means any text here`);
    } else {
      pattern += letter;
    }
    isEscaped = false;
  }
  return { op: "like", field: fieldOf(PropertyName.value), pattern };
}

/**
 * The same, but false instead of not known for a field without a value, as SLD has it. Only the opposite
 * of a condition needs that.
 */
function decided(filter: FeatureFilter): FeatureFilter {
  if ("filters" in filter) {
    return { ...filter, filters: filter.filters.map(decided) };
  }
  if ("filter" in filter || filter.op === "isNull" || !("field" in filter)) {
    return filter;
  }
  const { field } = filter;
  return {
    op: "and",
    filters: [{ op: "not", filter: { op: "isNull", field } }, filter],
  };
}

function conditionOf(condition: Condition): FeatureFilter {
  switch (condition.kind) {
    case "And":
    case "Or":
      return {
        op: condition.kind === "And" ? "and" : "or",
        filters: condition.items.map((item) => {
          if (item.kind === "Function") {
            throw new Untranslatable(`calculates with "${item.name}"`);
          }
          return conditionOf(item);
        }),
      };
    case "Not": {
      const inner = condition.comparisonOps ?? condition.logicOps ?? condition.spatialOps;
      if (inner === undefined) {
        throw new Untranslatable("has something that is not known");
      }
      return { op: "not", filter: decided(conditionOf(inner)) };
    }
    case "PropertyIsNull":
      return { op: "isNull", field: fieldOf(condition.PropertyName?.value) };
    case "PropertyIsBetween": {
      const { expression, LowerBoundary, UpperBoundary } = condition;
      return {
        op: "and",
        filters: [
          compared(">=", expression, LowerBoundary.expression),
          compared("<=", expression, UpperBoundary.expression),
        ],
      };
    }
    case "PropertyIsLike":
      return likeOf(condition);
    case "PropertyIsEqualTo":
    case "PropertyIsNotEqualTo":
    case "PropertyIsLessThan":
    case "PropertyIsLessThanOrEqualTo":
    case "PropertyIsGreaterThan":
    case "PropertyIsGreaterThanOrEqualTo": {
      const matchCase = "matchCase" in condition ? condition.matchCase : undefined;
      const [a, b] = condition.expression;
      return compared(OPERATORS[condition.kind], a, b, matchCase);
    }
    default:
      throw new Untranslatable(`compares places with "${condition.kind}"`);
  }
}

/** @throws Untranslatable when there is something in it that a layer cannot do. */
export function filterOf(filter: SldFilter): FeatureFilter {
  // They are in `FeatureId` or in `_Id`, by the version.
  if (Object.entries(filter).some(([name, ids]) => name.endsWith("Id") && ids.length > 0)) {
    throw new Untranslatable("is about the ids of features");
  }
  const condition = filter.comparisonOps ?? filter.logicOps ?? filter.spatialOps;
  if (condition === undefined) {
    throw new Untranslatable("is empty, or has something that is not known");
  }
  return conditionOf(condition);
}
