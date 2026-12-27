/** Shared public types of @map-worker/features. */
import type { FeatureField, PluginContract } from "@map-worker/core/plugin";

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
  readonly requests: object;
  readonly events: never;
  readonly info: {
    /** What is at a pixel, the topmost first. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
