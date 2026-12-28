/** What the page and the plugin of this demo say to each other. */
import type { KmlContract } from "@map-worker/kml";

export interface ViewerContract extends Omit<KmlContract, "events"> {
  readonly events:
    | KmlContract["events"]
    | {
        /** An image was drawn. */
        readonly type: "drawn";
        readonly milliseconds: number;
      };
}
