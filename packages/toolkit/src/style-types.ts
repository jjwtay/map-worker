/** Shared public types of @map-worker/toolkit: how the features of a layer look. */
import type { FeatureFilter } from "@map-worker/core/plugin";

/** How the features of a layer look. Lengths are in pixels of the page. */
export interface FeatureStyle {
  /**
   * The color of polygons and points, as CSS has it, or `"none"`.
   *
   * @defaultValue `"#3388ff66"`
   */
  readonly fill?: string;
  /**
   * The color of lines and outlines, as CSS has it, or `"none"`.
   *
   * @defaultValue `"#3388ff"`
   */
  readonly stroke?: string;
  /** @defaultValue `1.5` */
  readonly strokeWidth?: number;
  /** @defaultValue `5` */
  readonly pointRadius?: number;
}

/**
 * How some of the features of a layer look, at some scales. A scale has a denominator: 25,000 for
 * 1:25,000. A larger one is further away.
 */
export interface FeatureRule {
  /**
   * What the features are that it is for, as people read it in a legend.
   *
   * @defaultValue None: the legend has only the symbol.
   */
  readonly title?: string;
  /**
   * Which features it is for, with the conditions of a query. A property that is `null` meets no
   * comparison.
   *
   * @defaultValue All of them.
   */
  readonly filter?: FeatureFilter;
  /**
   * The nearest scale that it is for.
   *
   * @defaultValue None: also from as near as can be.
   */
  readonly minScaleDenominator?: number;
  /**
   * The scale at which it ends. It is not used at that scale itself.
   *
   * @defaultValue None: also from as far as can be.
   */
  readonly maxScaleDenominator?: number;
  /** @defaultValue What it leaves out is as in the `style` of the layer. */
  readonly style?: FeatureStyle;
}

/**
 * Another way to draw a layer, which is asked for by its name, as with `styles` of WMS. The `style` and
 * the `rules` of the layer itself are its default style.
 */
export interface NamedStyle {
  /** What it is asked for with. No two styles of a layer have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /** @defaultValue What it leaves out is as in the `style` of the layer. */
  readonly style?: FeatureStyle;
  /**
   * What is drawn at which scale, and how, as with the `rules` of the layer.
   *
   * @defaultValue None: all features are drawn, with `style`. Those of the layer are not used.
   */
  readonly rules?: readonly FeatureRule[];
}

/** What the options of a layer say about its look, for `LayerStyles` of `@map-worker/toolkit/drawing`. */
export interface StyledLayer {
  /** What the layer is asked for with. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  readonly style?: FeatureStyle;
  /**
   * What is drawn at which scale, and how. The first rule that fits a feature is used.
   *
   * @defaultValue None: all features are drawn, with `style`.
   */
  readonly rules?: readonly FeatureRule[];
  /**
   * Other ways to draw it, which are asked for by their names.
   *
   * @defaultValue None: there is only the default style.
   */
  readonly styles?: readonly NamedStyle[];
}
