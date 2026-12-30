/** Shared public types of @map-worker/features. */
import type { FeatureField, PluginContract } from "@map-worker/core/plugin";
import type { FeatureRule, FeatureStyle, FoundFeatures, NamedStyle } from "@map-worker/toolkit";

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

/** What the plugin and the page say to each other. */
export interface FeaturesContract extends PluginContract {
  readonly options: {
    readonly layers: readonly FeatureLayer[];
    readonly persist?: string;
    /** The complete URL of a module for other coordinate systems, which the worker imports. */
    readonly projections?: string;
  };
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
    readonly "application/geo+json": FoundFeatures;
  };
}
