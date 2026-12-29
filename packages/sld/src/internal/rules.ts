/**
 * Puts the rules of a style into the order of a layer. In SLD all rules that fit a feature draw it, the last
 * one on top. In a layer, only the first that fits does.
 */
import type { FeatureFilter } from "@map-worker/core/protocol";
import type { FeatureRule } from "@map-worker/features";

import { areDisjoint } from "./disjoint.js";
import { isEmpty, onTop, type Parts, type Report, styleOf } from "./parts.js";

/** A rule that was read. */
export interface ReadRule {
  readonly title: string | undefined;
  /** Nothing for all features, or for the rest of them. */
  readonly filter: FeatureFilter | undefined;
  /** Whether it is for the features that no other rule of its pass fits. */
  readonly isRest: boolean;
  /** The denominators of the scales. */
  readonly from: number;
  readonly to: number;
  readonly parts: Parts;
  readonly report: Report;
}

export interface ReadPass {
  /** In the order of drawing. */
  readonly rules: readonly ReadRule[];
  /** Whether only the first rule that fits draws a feature. */
  readonly isOnlyFirst: boolean;
}

type Scales = Pick<ReadRule, "from" | "to">;

export const overlap = (a: Scales, b: Scales): boolean => a.from < b.to && b.from < a.to;

const canBothFit = (a: ReadRule, b: ReadRule): boolean =>
  overlap(a, b) &&
  (a.filter === undefined || b.filter === undefined || !areDisjoint(a.filter, b.filter));

const hasPair = (
  rules: readonly ReadRule[],
  others: readonly ReadRule[],
  test: (a: ReadRule, b: ReadRule) => boolean,
): boolean => rules.some((a) => others.some((b) => a !== b && test(a, b)));

const isForAll = ({ filter, isRest }: ReadRule): boolean => filter === undefined && !isRest;

/** The rules of a pass that are only for some features, the one first that a layer has to use. */
function orderOf({ rules, isOnlyFirst }: ReadPass): readonly ReadRule[] {
  if (isOnlyFirst) {
    return [...rules.filter(({ isRest }) => !isRest), ...rules.filter(({ isRest }) => isRest)];
  }
  const all = rules.filter(isForAll);
  const some = rules.filter(({ filter }) => filter !== undefined);
  const rest = rules.filter(
    ({ isRest, from, to }) => isRest && !all.some((other) => other.from <= from && other.to >= to),
  );
  const drawing = some.filter(({ parts }) => !isEmpty(parts));
  // Those that draw nothing only keep their features from the rest.
  const empty = rest.length === 0 ? [] : some.filter(({ parts }) => isEmpty(parts));
  return [
    ...(hasPair(drawing, drawing, canBothFit) ? drawing.toReversed() : drawing),
    ...empty,
    ...rest.toReversed(),
  ];
}

/** Cuts the scales of a rule where one of the others begins or ends. */
function cut({ from, to }: Scales, others: readonly Scales[]): readonly Scales[] {
  const inside = others
    .flatMap((other) => [other.from, other.to])
    .filter((scale) => scale > from && scale < to);
  const edges = [from, ...[...new Set(inside)].toSorted((a, b) => a - b), to];
  return edges.slice(1).map((end, index) => ({ from: edges[index] ?? from, to: end }));
}

/** Puts neighbors together that look the same. */
function joined(rules: readonly (Scales & { readonly rule: FeatureRule })[]) {
  const result: (Scales & { readonly rule: FeatureRule })[] = [];
  for (const next of rules) {
    const last = result.at(-1);
    if (last?.to === next.from && JSON.stringify(last.rule) === JSON.stringify(next.rule)) {
      result.splice(-1, 1, { ...last, to: next.to });
    } else {
      result.push(next);
    }
  }
  return result;
}

/**
 * Gives the rules for a layer.
 *
 * @param passes - In the order of drawing: all features are drawn with one before any is with the next.
 * @param report - For what is about the whole style.
 */
export function layerRules(passes: readonly ReadPass[], report: Report): readonly FeatureRule[] {
  const drawn = passes.flatMap(({ rules }) => rules);
  // These are drawn with every other one, so they become a part of each.
  const all = passes
    .flatMap(({ rules, isOnlyFirst }) => (isOnlyFirst ? [] : rules.filter(isForAll)))
    .filter(({ parts }) => !isEmpty(parts));
  const some = passes.map(orderOf);

  const areSeparate = !some.some((rules, index) =>
    hasPair(rules, some.slice(index + 1).flat(), canBothFit),
  );
  const isAmbiguous = some.some((rules, index) => {
    const own = rules.filter(({ parts, isRest }) => !isRest && !isEmpty(parts));
    return passes[index]?.isOnlyFirst !== true && hasPair(own, own, canBothFit);
  });
  if (isAmbiguous || !areSeparate) {
    report("several rules can fit the same feature, and only the last of them is drawn");
  }

  const place = (rule: ReadRule): number => drawn.indexOf(rule);
  /** What a rule and those for all features draw together, at each of the scales. */
  const together = (rule: ReadRule | undefined, scales: Scales): readonly FeatureRule[] => {
    const pieces = cut(scales, all).flatMap((piece) => {
      const layers = [
        ...all.filter((one) => overlap(one, piece)),
        ...(rule ? [rule] : []),
      ].toSorted((a, b) => place(a) - place(b));
      const own = rule ?? layers.at(-1);
      if (own === undefined) {
        return [];
      }
      const parts = layers.reduce<Parts>((sum, one) => onTop(sum, one.parts, own.report), {});
      const { title, filter } = own;
      const style = styleOf(parts, own.report);
      const made: FeatureRule = {
        ...(title !== undefined && { title }),
        ...(filter !== undefined && { filter }),
        style,
      };
      return [{ ...piece, rule: made }];
    });
    return joined(pieces).map(({ from, to, rule: made }) => ({
      ...made,
      ...(from > 0 && { minScaleDenominator: from }),
      ...(to < Infinity && { maxScaleDenominator: to }),
    }));
  };
  const whole = {
    from: Math.min(...all.map(({ from }) => from)),
    to: Math.max(...all.map(({ to }) => to)),
  };
  // Then each feature has a rule already, which these are a part of.
  const isCovered = some
    .flat()
    .some(({ isRest, from, to }) => isRest && from <= whole.from && to >= whole.to);
  return [
    // The last one is on top. When that does not matter, a legend has them as the document does.
    ...(areSeparate ? some : some.toReversed()).flat().flatMap((rule) => together(rule, rule)),
    ...(all.length === 0 || isCovered ? [] : together(undefined, whole)),
  ];
}
