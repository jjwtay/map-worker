/** Shared public types of @map-worker/features. */
import type { FeatureField, FeatureFilter, PluginContract } from "@map-worker/core/plugin";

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

/** GeoJSON to begin with. Its coordinates are in degrees, longitude first. */
export interface FeatureData {
  readonly type: "FeatureCollection";
  readonly features: readonly {
    /** `"Feature"`. It is text here, since that is what TypeScript makes of an imported file. */
    readonly type?: string;
    readonly id?: string | number | undefined;
    /** Its coordinates are checked when it is loaded. */
    readonly geometry: { readonly type: string; readonly coordinates?: unknown } | null;
    readonly properties: Readonly<Record<string, unknown>> | null;
  }[];
}

/** A layer of features. */
export interface FeatureLayer {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The features that it begins with, or the URL of a file with them, which the worker loads.
   *
   * @defaultValue None.
   */
  readonly data?: FeatureData | string | URL;
  /**
   * The fields of its features. Properties that are not in it are left out.
   *
   * @defaultValue Those that `data` has. A field whose values are of several types, or are objects,
   * becomes text.
   */
  readonly fields?: readonly FeatureField[];
  readonly style?: FeatureStyle;
  /**
   * What is drawn at which scale, and how. The first rule that fits a feature is used, and a feature
   * that none fits is not drawn, nor found by a click. A query still gives it.
   *
   * @defaultValue None: all features are drawn, with `style`.
   */
  readonly rules?: readonly FeatureRule[];
  /**
   * Other ways to draw it, such as in other colors. Each is asked for by its name.
   *
   * @defaultValue None: there is only the default style.
   */
  readonly styles?: readonly NamedStyle[];
}

/** A feature that is at a pixel, as in GeoJSON. */
export interface FoundFeature {
  readonly type: "Feature";
  readonly id: string;
  readonly geometry: object | null;
  readonly properties: Readonly<Record<string, unknown>>;
}

/** What the plugin and the page say to each other. */
export interface FeaturesContract extends PluginContract {
  readonly options: { readonly layers: readonly FeatureLayer[]; readonly persist?: string };
  readonly messages: never;
  readonly requests: {
    /**
     * Replaces the `styles` of a layer, while it is on the map. When a rule is wrong, it is refused,
     * and the layer keeps those that it had.
     */
    readonly styles: {
      readonly message: { readonly layer: string; readonly styles: readonly NamedStyle[] };
      readonly answer: void;
    };
  };
  readonly events: never;
  readonly info: {
    /** What is at a pixel, the topmost first. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
