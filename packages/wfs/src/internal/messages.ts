/** What the two halves of WFS say to each other. */
import type { FeatureEdit, FeatureQuery, FeatureSelection } from "@map-worker/core/protocol";

/** What the page asks. */
export type WfsRequest =
  | { readonly type: "getFeatureTypes" }
  | { readonly type: "getFeature"; readonly query: FeatureQuery }
  | { readonly type: "countFeatures"; readonly selection: FeatureSelection }
  | { readonly type: "transaction"; readonly edits: readonly FeatureEdit[] };

/** What the worker says by itself: the feature types have changed. */
export interface WfsEvent {
  readonly type: "featureTypes";
}
