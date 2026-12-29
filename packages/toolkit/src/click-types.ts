/** Shared public types of @map-worker/toolkit: what a click on a map finds. */

/** A feature that is at a pixel, as in GeoJSON. */
export interface FoundFeature {
  readonly type: "Feature";
  readonly id: string;
  readonly geometry: object | null;
  readonly properties: Readonly<Record<string, unknown>>;
}

/** All that is at a pixel, the topmost first, as in GeoJSON. */
export interface FoundFeatures {
  readonly type: "FeatureCollection";
  readonly features: readonly FoundFeature[];
}
