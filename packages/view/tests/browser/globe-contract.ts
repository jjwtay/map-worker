import type { PluginContract, RenderRequest } from "@map-worker/core/plugin";

import type { ViewCamera, ViewMessage } from "../../src/plugin.js";

/** A camera with something that only the plugin knows about. */
export interface GlobeCamera extends ViewCamera {
  /** What the image is filled with. */
  readonly color: string;
}

export interface GlobeContract extends PluginContract {
  /** By the name of a layer, its CRSs. */
  readonly options: Readonly<Record<string, readonly string[]>>;
  readonly messages: ViewMessage<GlobeCamera> | { readonly type: "globe:other" };
  readonly requests: {
    readonly "globe:seen": {
      readonly message: object;
      readonly answer: {
        readonly cameras: readonly GlobeCamera[];
        readonly requests: readonly RenderRequest[];
      };
    };
    readonly "globe:changed": { readonly message: object; readonly answer: boolean };
  };
}
