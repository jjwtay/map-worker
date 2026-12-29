/** The types of the features of a layer: what a plugin has, and what a protocol asks for. */
import type { BoundingBox } from "./types.js";

/** The value of a property. */
export type FeatureValue = string | number | boolean | Date | null;

/** What a layer knows about one property of its features. */
export interface FeatureField {
  readonly name: string;
  readonly type: "string" | "integer" | "number" | "boolean" | "date" | "dateTime";
  /** @defaultValue `false`: it can be `null`. */
  readonly required?: boolean;
}

/** A geometry as in GeoJSON, in degrees, longitude first. */
export type FeatureGeometry =
  | { readonly type: "Point"; readonly coordinates: readonly number[] }
  | { readonly type: "MultiPoint"; readonly coordinates: readonly (readonly number[])[] }
  | { readonly type: "LineString"; readonly coordinates: readonly (readonly number[])[] }
  | {
      readonly type: "MultiLineString";
      readonly coordinates: readonly (readonly (readonly number[])[])[];
    }
  | { readonly type: "Polygon"; readonly coordinates: readonly (readonly (readonly number[])[])[] }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly (readonly number[])[])[])[];
    };

/** A feature. Its `id` is unique in its layer. */
export interface MapFeature {
  readonly id: string;
  readonly geometry: FeatureGeometry | null;
  readonly properties: Readonly<Record<string, FeatureValue>>;
}

/** A condition: plain data, since it is sent to the worker. */
export type FeatureFilter =
  | { readonly op: "and" | "or"; readonly filters: readonly FeatureFilter[] }
  | { readonly op: "not"; readonly filter: FeatureFilter }
  | {
      readonly op: "=" | "<>" | "<" | "<=" | ">" | ">=";
      readonly field: string;
      readonly value: Exclude<FeatureValue, null>;
    }
  /** `%` is any text, and `_` any character. */
  | { readonly op: "like"; readonly field: string; readonly pattern: string }
  | { readonly op: "isNull"; readonly field: string }
  /**
   * How the feature lies to the geometry: `within` is for features that are within it, and `contains`
   * for those that have it in them.
   */
  | {
      readonly op: "intersects" | "within" | "contains" | "disjoint";
      readonly geometry: FeatureGeometry;
    }
  /** Features that are at most so many meters from the geometry. */
  | { readonly op: "dwithin"; readonly geometry: FeatureGeometry; readonly meters: number };

/** What a layer says about its features. */
export interface FeatureDescription {
  readonly fields: readonly FeatureField[];
  /** @defaultValue None: it can be any. */
  readonly geometryType?: FeatureGeometry["type"];
  /** The conditions that it can look for. The core refuses others. */
  readonly filters: readonly FeatureFilter["op"][];
}

/** Which features of a layer to look for. All conditions have to be met. */
export interface FeatureSelection {
  readonly layer: string;
  readonly ids?: readonly string[];
  /** In degrees, as `[west, south, east, north]`. */
  readonly bbox?: BoundingBox;
  readonly filter?: FeatureFilter;
}

/** Which features to give, and what of them. */
export interface FeatureQuery extends FeatureSelection {
  /** @defaultValue All properties. */
  readonly fields?: readonly string[];
  /** @defaultValue `true` */
  readonly geometry?: boolean;
  /** @defaultValue By id, so that pages do not overlap. */
  readonly sortBy?: readonly { readonly field: string; readonly descending?: boolean }[];
  /** @defaultValue `0` */
  readonly offset?: number;
  /** How many at most. It has no default here: a protocol always gives one. */
  readonly limit: number;
}

/** Some of the features that were asked for. */
export interface FeaturePage {
  readonly features: readonly MapFeature[];
  /** Whether there are more after these. */
  readonly more: boolean;
}

/** One change. */
export type FeatureEdit =
  | {
      readonly type: "insert";
      readonly layer: string;
      /** Without an id, the plugin makes one. */
      readonly feature: Omit<MapFeature, "id"> & { readonly id?: string };
    }
  | {
      readonly type: "update";
      readonly layer: string;
      readonly id: string;
      /** Without it, the geometry stays. */
      readonly geometry?: FeatureGeometry | null;
      /** Only those that change. */
      readonly properties?: Readonly<Record<string, FeatureValue>>;
    }
  | { readonly type: "delete"; readonly layer: string; readonly id: string };

/** The ids of the features that were changed, in the order of the edits. */
export interface EditAnswer {
  readonly ids: readonly string[];
}

/** What a layer plugin does with features. It is its optional property `features`. */
export interface FeatureSource {
  /** Gives `undefined` for a layer that has no features to ask for, such as a group. */
  readonly describe: (layer: string) => FeatureDescription | undefined;
  readonly query: (query: FeatureQuery, signal: AbortSignal) => Promise<FeaturePage>;
  readonly count: (selection: FeatureSelection, signal: AbortSignal) => Promise<number>;
  /**
   * Makes all of the changes, or none and rejects: with a `MapWorkerError` whose code is
   * `FeatureNotFound` or `InvalidFeature`, when it is about one feature. Without this method, the
   * features can only be read.
   *
   * It calls `invalidate` itself. Give that the area in the CRS of the map: for an area in
   * another one, all images of the layer are dropped.
   */
  readonly edit?: (edits: readonly FeatureEdit[]) => Promise<EditAnswer>;
}
