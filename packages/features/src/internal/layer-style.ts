/** Which style the features of a layer have, by its rules and the scale of the map. */
import {
  type FeatureDescription,
  type FeatureFilter,
  MapWorkerError,
} from "@map-worker/core/plugin";

import type { FeatureLayer, FeatureRule } from "../types.js";
import { type Look, lookOf, reachOf } from "./look.js";

/** The size of a pixel in meters by which OGC defines the scale of a map. */
const PIXEL = 0.000_28;
/** Tiles of the same zoom differ by rounding, and must not get different rules. */
const TOLERANCE = 1e-6;

/** How to draw a layer at one scale. */
export interface ScaleStyle {
  /** What to ask the store for: `rule` of a shape is then the place of its look. */
  readonly filters?: readonly (FeatureFilter | undefined)[];
  /** The only one, when there are no filters. */
  readonly looks: readonly Look[];
}

/** A look, and what a legend says about it. */
export interface TitledLook extends Pick<FeatureRule, "filter" | "title"> {
  readonly look: Look;
}

interface Rule extends TitledLook {
  readonly from: number;
  readonly to: number;
}

/** How far the largest of the looks reaches past a geometry, in pixels of the page. */
export function farthest(looks: readonly Look[]): number {
  return Math.max(0, ...looks.map(reachOf));
}

function rulesAt(rules: readonly Rule[], scale: number): readonly Rule[] {
  return rules.filter(({ from, to }) => from <= scale && scale < to);
}

/** The style and the rules of a layer. */
export class LayerStyle {
  readonly #only: Look;
  /** For the legend of a layer without rules. */
  readonly #whole: TitledLook;
  readonly #rules: readonly Rule[] | undefined;
  /** How far any feature reaches past its geometry, at any scale, in pixels of the page. */
  readonly reach: number;

  /** @param layer - What the options say. Its `name` is for the legend when it has no `title`. */
  constructor({
    name,
    title: shown = name,
    style,
    rules,
  }: Partial<Pick<FeatureLayer, "name" | "title" | "style" | "rules">>) {
    this.#only = lookOf(style);
    this.#whole = { look: this.#only, ...(shown !== undefined && { title: shown }) };
    this.#rules = rules?.map(
      ({
        filter,
        title,
        minScaleDenominator: from = 0,
        maxScaleDenominator: to = Number.POSITIVE_INFINITY,
        style: own,
      }) => ({
        ...(filter !== undefined && { filter }),
        ...(title !== undefined && { title }),
        from: from * (1 - TOLERANCE),
        to: to * (1 - TOLERANCE),
        look: lookOf({ ...style, ...own }),
      }),
    );
    this.reach = farthest(this.#rules?.map(({ look }) => look) ?? [this.#only]);
  }

  /**
   * What there is to say in a legend.
   *
   * @param scale - The denominator of the scale of the map. `undefined` is for all scales.
   */
  legend(scale: number | undefined): readonly TitledLook[] {
    if (this.#rules === undefined) {
      return [this.#whole];
    }
    return scale === undefined ? this.#rules : rulesAt(this.#rules, scale);
  }

  /**
   * How to draw it at one scale.
   *
   * @param metersPerPixel - How many meters a pixel of the page has.
   */
  at(metersPerPixel: number): ScaleStyle {
    if (this.#rules === undefined) {
      return { looks: [this.#only] };
    }
    const rules = rulesAt(this.#rules, metersPerPixel / PIXEL);
    return { filters: rules.map(({ filter }) => filter), looks: rules.map(({ look }) => look) };
  }
}

function checkFilter({ fields, filters }: FeatureDescription, filter: FeatureFilter): void {
  if (!filters.includes(filter.op)) {
    throw new MapWorkerError("InvalidFilter", `"${filter.op}" is not possible here`);
  }
  if ("field" in filter && !fields.some(({ name }) => name === filter.field)) {
    throw new MapWorkerError("InvalidFilter", `there is no field "${filter.field}"`);
  }
  const inner = "filters" in filter ? filter.filters : "filter" in filter ? [filter.filter] : [];
  for (const one of inner) {
    checkFilter({ fields, filters }, one);
  }
}

/**
 * Finds out whether the rules of a layer can be used, so that it is not the first image that fails.
 *
 * @param description - What the store says about the layer.
 * @param tryFilter - Rejects when the store cannot use a filter, such as for a value of a wrong type.
 */
export async function checkRules(
  { name, rules = [] }: Pick<FeatureLayer, "name" | "rules">,
  description: FeatureDescription,
  tryFilter: (filter: FeatureFilter) => Promise<unknown>,
): Promise<void> {
  for (const [index, rule] of rules.entries()) {
    const { filter, minScaleDenominator = 0, maxScaleDenominator } = rule;
    const which = `The rule ${index + 1} of the layer "${name}" is wrong`;
    if (maxScaleDenominator !== undefined && !(minScaleDenominator < maxScaleDenominator)) {
      throw new Error(`${which}: its minScaleDenominator is not less than its maxScaleDenominator`);
    }
    if (filter !== undefined) {
      try {
        checkFilter(description, filter);
        await tryFilter(filter);
      } catch (error) {
        throw error instanceof MapWorkerError
          ? new MapWorkerError(error.code, `${which}: ${error.message}`, name)
          : error;
      }
    }
  }
}
