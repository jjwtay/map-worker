/** Shared public types of @map-worker/wfs. */
import type {
  BoundingBox,
  FeatureDescription,
  FeatureFilter,
  FeatureGeometry,
  FeatureQuery,
  FeatureValue,
  MapFeature,
} from "@map-worker/core/protocol";

/** A layer whose features can be asked for. */
export interface FeatureType extends FeatureDescription {
  /** What it is asked for with: the name of the layer. */
  readonly name: string;
  /** The title for people. */
  readonly title: string;
  /** Where it has something, in degrees, when the plugin says so. */
  readonly bounds?: BoundingBox;
  /** Whether its features can be changed, and not only be read. */
  readonly editable: boolean;
}

/** Which features to look for. All conditions have to be met. */
export interface SelectOptions {
  /** The name of the feature type: that of its layer. */
  readonly typeName: string;
  /** Only the features with these ids. */
  readonly ids?: readonly string[];
  /** Only the features in this box, as `[west, south, east, north]` in degrees. */
  readonly bbox?: BoundingBox;
  /** Only the features that meet a condition. The feature type says which there can be. */
  readonly filter?: FeatureFilter;
  /**
   * How long it can take, in milliseconds.
   *
   * @defaultValue That of `wfs()`.
   */
  readonly timeoutMs?: number;
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal;
}

/** Which features to give, and what of them. */
export interface GetFeatureOptions extends SelectOptions {
  /**
   * The names of the properties to give.
   *
   * @defaultValue All of them.
   */
  readonly properties?: readonly string[];
  /**
   * Whether to give the geometries. A table does not need them.
   *
   * @defaultValue `true`
   */
  readonly geometry?: boolean;
  /**
   * The order.
   *
   * @defaultValue By id.
   */
  readonly sortBy?: FeatureQuery["sortBy"];
  /**
   * How many features to give at most. It is made smaller when `wfs()` has a smaller `maxCount`.
   *
   * @defaultValue The `defaultCount` of `wfs()`.
   */
  readonly count?: number;
  /**
   * How many features to leave out: the `nextStartIndex` of the page before.
   *
   * @defaultValue `0`
   */
  readonly startIndex?: number;
}

/** A feature as in GeoJSON, in degrees. */
export interface WfsFeature extends MapFeature {
  readonly type: "Feature";
}

/** Features as in GeoJSON. */
export interface FeatureCollection {
  readonly type: "FeatureCollection";
  readonly features: readonly WfsFeature[];
  /** The `startIndex` of the next page, when there are more features. */
  readonly nextStartIndex?: number;
}

/** A feature to add. One that `getFeature` gave can be used, with the `typeName` besides. */
export interface InsertFeature {
  readonly typeName: string;
  /** @defaultValue One that the layer makes. */
  readonly id?: string;
  /** In degrees, longitude first. */
  readonly geometry: FeatureGeometry | null;
  readonly properties: Readonly<Record<string, FeatureValue>>;
}

/** What to change of a feature. */
export interface UpdateFeature {
  readonly typeName: string;
  readonly id: string;
  /** @defaultValue It stays as it is. */
  readonly geometry?: FeatureGeometry | null;
  /** Only the properties that change. The others stay as they are. */
  readonly properties?: Readonly<Record<string, FeatureValue>>;
}

/** A feature to delete. */
export interface DeleteFeature {
  readonly typeName: string;
  readonly id: string;
}

/**
 * Changes that are made together. They are made in the order delete, update and insert, so that
 * the id of a feature that is deleted can be used again.
 */
export interface TransactionOptions extends Pick<SelectOptions, "signal" | "timeoutMs"> {
  readonly insert?: readonly InsertFeature[];
  readonly update?: readonly UpdateFeature[];
  readonly delete?: readonly DeleteFeature[];
}

/** What came of a transaction. */
export interface TransactionResult {
  /** The ids of the features that were added, in the order of `insert`. */
  readonly insertedIds: readonly string[];
}

/** The layers of a plugin that were added to WFS. */
export interface WfsLayers {
  /** Takes the layers out of WFS. The plugin stays in the worker, for other protocols. */
  readonly remove: () => Promise<void>;
}
