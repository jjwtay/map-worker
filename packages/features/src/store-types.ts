/** What a store of features is: the interface between the plugin and where its features are. */
import type {
  BoundingBox,
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeatureField,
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
   */
  readonly shapes: (
    layer: string,
    boxes: readonly BoundingBox[],
    signal: AbortSignal,
  ) => Promise<readonly (readonly Shape[])[]>;
  /** Makes all of the changes, or none and rejects. */
  readonly edit: (edits: readonly FeatureEdit[]) => Promise<StoreEditAnswer>;
  /** Is called when the plugin is removed. */
  readonly close?: () => Promise<void>;
}

/** A layer to keep in a store, with the features that it begins with. */
export interface StoreLayer {
  readonly name: string;
  readonly fields: readonly FeatureField[];
  readonly features: readonly MapFeature[];
}
