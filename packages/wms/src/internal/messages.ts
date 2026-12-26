/** What the two halves of WMS say to each other. It is not public, and changes together. */
import type { DrawOptions, InfoJob } from "@map-worker/core/protocol";

export interface WmsServerOptions {
  readonly title: string;
}

export type WmsRequest =
  | { readonly type: "getCapabilities" }
  | { readonly type: "getMap"; readonly map: DrawOptions }
  | { readonly type: "getFeatureInfo"; readonly job: InfoJob };

export interface WmsEvent {
  readonly type: "capabilities";
  readonly updateSequence: string;
}
