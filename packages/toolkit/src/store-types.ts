/** What a store of features is: the interface between the plugin and where its features are. */
import type {
  BoundingBox,
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeatureField,
  FeatureFilter,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
  MapFeature,
} from "@map-worker/core/plugin";

/** A feature as it is drawn. */
export interface Shape {
  readonly id: string;
  /** The geometry as WKB with two dimensions, in degrees, longitude first. */
  readonly wkb: Uint8Array;
  /** The lines of its outline, as WKB, when that is known and is not all around an area. */
  readonly outline?: Uint8Array;
  /** The place of the first of the `filters` that it fits, when there were any. */
  readonly rule?: number;
}

/** An area in which features have changed. */
export interface ChangedArea {
  readonly layer: string;
  /** In degrees, as `[west, south, east, north]`. */
  readonly bbox: BoundingBox;
}

/** What came of the edits. */
export interface StoreEditAnswer extends EditAnswer {
  /** Where the features that have changed were, and where they are. */
  readonly changed: readonly ChangedArea[];
}

/**
 * Keeps the features of some layers, and finds them again. It knows nothing of drawing. Each
 * store belongs to one plugin: others go through the core.
 *
 * What it is asked was checked by the core: the layer, its fields and its filters are there.
 */
export interface FeatureStore {
  /** Gives `undefined` for a layer that it does not have. */
  readonly describe: (layer: string) => FeatureDescription | undefined;
  readonly query: (query: FeatureQuery, signal: AbortSignal) => Promise<FeaturePage>;
  readonly count: (selection: FeatureSelection, signal: AbortSignal) => Promise<number>;
  /**
   * Gives what is to be drawn in each of the boxes, always in the same order: what comes later is
   * on top. Several boxes at once are for stores in which each question takes time.
   *
   * With `filters`, only the features that fit one of them, each with the first that it fits as its
   * `rule`. `undefined` in the list fits all. What is not known to be true, as with `null`, does not
   * fit.
   */
  readonly shapes: (
    layer: string,
    boxes: readonly BoundingBox[],
    signal: AbortSignal,
    filters?: readonly (FeatureFilter | undefined)[],
  ) => Promise<readonly (readonly Shape[])[]>;
  /** Makes all of the changes, or none and rejects. */
  readonly edit: (edits: readonly FeatureEdit[]) => Promise<StoreEditAnswer>;
  /** Is called when the plugin is removed. */
  readonly close?: () => Promise<void>;
}

/**
 * A layer of a store that saves. What it begins with is only loaded when nothing was saved of it.
 */
export interface SavedStoreLayer {
  readonly name: string;
  /**
   * The fields of its features, also of those that were saved.
   *
   * @defaultValue Those that were saved, or that `load` gives.
   */
  readonly fields?: readonly FeatureField[];
  /** Gives what the layer begins with, which is saved then. */
  readonly load: () => Promise<Pick<StoreLayer, "features" | "fields">>;
}

/** A layer to keep in a store, with the features that it begins with. */
export interface StoreLayer {
  readonly name: string;
  readonly fields: readonly FeatureField[];
  readonly features: readonly MapFeature[];
}
