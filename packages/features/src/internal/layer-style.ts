/** Which style the features of a layer have, by its rules and the scale of the map. */
import {
  type FeatureDescription,
  type FeatureFilter,
  type MapStyle,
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

type StyleParts = "name" | "title" | "style" | "rules" | "styles";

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

/** All styles of a layer: the default one, and those with a name. */
export class LayerStyles {
  readonly #default: LayerStyle;
  readonly #named: ReadonlyMap<string, LayerStyle>;
  /** Those with a name, for the `styles` of a `MapLayer`. */
  readonly names: readonly MapStyle[];
  /** How far any feature reaches past its geometry, in any style, in pixels of the page. */
  readonly reach: number;

  /**
   * @param layer - What the options say.
   * @throws TypeError when a style has no name, or that of another one.
   */
  constructor(layer: Partial<Pick<FeatureLayer, StyleParts>>) {
    const { name = "", title, style, styles = [] } = layer;
    this.#default = new LayerStyle(layer);
    const named = new Map<string, LayerStyle>();
    for (const { name: own, style: look, rules } of styles) {
      if (own === "") {
        throw new TypeError(`A style of the layer "${name}" has no name`);
      }
      if (named.has(own)) {
        throw new TypeError(`The layer "${name}" has two styles "${own}"`);
      }
      const whole = { name, style: { ...style, ...look }, ...(title !== undefined && { title }) };
      named.set(own, new LayerStyle({ ...whole, ...(rules !== undefined && { rules }) }));
    }
    this.#named = named;
    this.names = styles.map(({ name: own, title: shown = own }) => ({ name: own, title: shown }));
    this.reach = Math.max(this.#default.reach, ...[...named.values()].map(({ reach }) => reach));
  }

  /**
   * The style with a name, or the default one.
   *
   * @throws MapWorkerError when there is none with this name.
   */
  of(name = ""): LayerStyle {
    const style = name === "" ? this.#default : this.#named.get(name);
    if (style === undefined) {
      throw new MapWorkerError("StyleNotDefined", `There is no style "${name}"`);
    }
    return style;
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
 * Finds out whether the rules of a layer and of its styles can be used, so that it is not the first image
 * that fails.
 *
 * @param description - What the store says about the layer.
 * @param tryFilter - Rejects when the store cannot use a filter, such as for a value of a wrong type.
 */
export async function checkRules(
  { name, rules = [], styles = [] }: Pick<FeatureLayer, "name" | "rules" | "styles">,
  description: FeatureDescription,
  tryFilter: (filter: FeatureFilter) => Promise<unknown>,
): Promise<void> {
  const layer = `the layer "${name}"`;
  const all = [
    ...rules.map((rule, index) => ({ rule, which: `${index + 1} of ${layer}` })),
    ...styles.flatMap(({ name: style, rules: own = [] }) =>
      own.map((rule, index) => ({
        rule,
        which: `${index + 1} of the style "${style}" of ${layer}`,
      })),
    ),
  ];
  for (const { rule, which } of all) {
    const { filter, minScaleDenominator = 0, maxScaleDenominator } = rule;
    const wrong = `The rule ${which} is wrong`;
    if (maxScaleDenominator !== undefined && !(minScaleDenominator < maxScaleDenominator)) {
      throw new Error(`${wrong}: its minScaleDenominator is not less than its maxScaleDenominator`);
    }
    if (filter !== undefined) {
      try {
        checkFilter(description, filter);
        await tryFilter(filter);
      } catch (error) {
        throw error instanceof MapWorkerError
          ? new MapWorkerError(error.code, `${wrong}: ${error.message}`, name)
          : error;
      }
    }
  }
}
