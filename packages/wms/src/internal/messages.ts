/** What the two halves of WMS say to each other. It is not public, and changes together. */
import type { DrawOptions, InfoJob, LegendRequest } from "@map-worker/core/protocol";

export interface WmsServerOptions {
  readonly title: string;
}

export type WmsRequest =
  | { readonly type: "getCapabilities" }
  | { readonly type: "getMap"; readonly map: DrawOptions }
  | { readonly type: "getLabels"; readonly map: DrawOptions }
  | { readonly type: "getFeatureInfo"; readonly job: InfoJob }
  | {
      readonly type: "getLegendGraphic";
      readonly legend: LegendRequest;
      /** How to put the entries on one image. Without it, they are the answer. */
      readonly sheet?: LegendSheet;
    };

/** How the image of a legend looks. The colors are as in CSS. */
export interface LegendSheet {
  readonly pixelRatio: number;
  readonly color: string;
  readonly bgcolor?: string;
  readonly format?: string;
}

/** The image of a legend, or none when the layer has no legend. */
export interface LegendSheetAnswer {
  readonly image?: ImageBitmap | Blob;
}

/** The capabilities have changed: the only thing that the server says on its own. */
export interface WmsEvent {
  readonly updateSequence: string;
}
